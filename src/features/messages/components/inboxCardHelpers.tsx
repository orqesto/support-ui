import { LIFECYCLE_LABELS, QUEUE_LABELS, SLA_LABELS } from '@/lib/threadStateLabels';
import type { ReactNode } from 'react';
import type { Message } from '@/types';
import type { MessageThread } from '@/services/message.service';
import { getSpamCheck, hasMessageAttachments, isSuspiciousThread } from '@/lib/messageHelpers';
import { isJunkSpamCategory, isSpamThread } from '@/lib/spamVerdict';
import { formatDuration } from '@/lib/utils';
import type { ContradictionCheckMetadata, MessageAttachmentsAnalyzed } from '@/types/ai';
import { readNoReplyMarker } from './noReplyMarker';
import type { AiStateValue } from './aiStateOptions';
import { CHIP_LABELS } from './signalLabels';
import { notCustomerWorkMark } from './notCustomerWork';
import {
  draftTooltipLead,
  hasActiveContradiction,
  namedReviewReason,
  NEEDS_REVIEW_REASON_LABELS,
  needsReviewTooltip,
} from './aiFlagCopy';
import { sentenceCase, statusLabel } from './messageDetailConstants';
import { resolutionClock } from './slaResolutionClock';

/**
 * Shared derivations for the redesigned inbox cards (MessageListItem + KanbanCard).
 *
 * Card principle (from CLAUDE_CODE_PROMPT_inbox_cards.md): a card answers
 * which queue, is it mine/grabbable, how urgent, whose move, is it risky.
 * Everything else waits for the detail view.
 */

// The one "is this thread spam now" rule lives in lib/spamVerdict (header, detail flags, strip,
// cards and badges all read it); re-exported here for the suites that import it from here.
export { isSpamThread } from '@/lib/spamVerdict';

export type SpineColor = 'red' | 'amber' | 'blue' | 'green' | 'calm' | 'none';

/**
 * Status spine — the 3px left edge of a row, card and board card (Messages list v4 `spine()`):
 *   - red    = SLA breached, or spam (kept from the inbox-card spec: a spam thread in a work view
 *              must not look like ordinary work)
 *   - amber  = SLA at risk
 *   - blue   = open or in progress — work that is ours
 *   - calm   = pending or on hold — waiting, not ours right now
 *   - green  = resolved (closed is calm: its chip is grey, see closedStatusMeta)
 *   - none   = triage mail (not analysed / archived), which has no work status
 *
 * The status is the THREAD's (`deriveWorkflowStatus` on its latest message, as the Status column
 * reads it), so the edge and the Status cell never disagree.
 */
export const getSpine = (message: Message, thread: MessageThread): SpineColor => {
  if (isSpamThread(message)) return 'red';

  const slaTone = computeSlaTone(message);
  if (slaTone === 'breach') return 'red';
  if (slaTone === 'risk') return 'amber';

  const statusMessage = thread.latestMessage ?? message;
  // Closed (and not-customer-work) wears a grey chip, "never Resolved's green" (closedStatusMeta),
  // so its edge is calm too — not the green `deriveWorkflowStatus`'s `resolved` would give it.
  if (statusMessage.status === 'closed') return 'calm';
  const status = deriveWorkflowStatus({
    status: statusMessage.status,
    parkedAt: statusMessage.parkedAt,
    lastReplyFromClient: statusMessage.lastReplyFromClient ?? thread.lastReplyFromClient,
  });
  if (status === 'resolved') return 'green';
  if (status === 'open' || status === 'in_progress') return 'blue';
  if (status === 'pending' || status === 'on_hold') return 'calm';
  return 'none';
};

/** Maps spine color → Tailwind classes (dark+light tuned). */
export const SPINE_BG: Record<SpineColor, string> = {
  red: 'bg-destructive',
  amber: 'bg-warning',
  blue: 'bg-primary',
  green: 'bg-success',
  // The design's calm edge (#8A919E light / #6B7383 dark): --border-strong was nearly the card's
  // own border in dark (staging 2026-10-23), so the Pending lane's edge did not show.
  calm: 'bg-muted-foreground/60',
  none: 'bg-transparent',
};

/**
 * The five canonical WORK statuses (locked with the user 2026-07-13). Mirrors the
 * BE `WorkflowStatus` in `BE-service/.../services/workflowStatus.ts`. Three are
 * AUTOMATIC (derived from replies, not settable): open/in_progress/pending; two
 * are MANUAL agent actions: on_hold (park) and resolved.
 */
export type WorkflowStatus = 'open' | 'in_progress' | 'pending' | 'on_hold' | 'resolved';

/** Whether a work status is set automatically (derived) vs a manual agent action. */
export const AUTOMATIC_WORK_STATUSES: readonly WorkflowStatus[] = [
  'open',
  'in_progress',
  'pending',
];

/** Single source of the label + chip colors per work status (badge, header, select all read this). */
export const WORKFLOW_STATUS_META: Record<WorkflowStatus, { label: string; className: string }> = {
  open: { label: LIFECYCLE_LABELS.open, className: 'bg-foreground/10 text-foreground' },
  in_progress: { label: LIFECYCLE_LABELS.in_progress, className: 'bg-muted text-muted-foreground' },
  pending: {
    label: LIFECYCLE_LABELS.awaiting,
    className: 'text-warning border border-warning-line',
  },
  on_hold: { label: LIFECYCLE_LABELS.on_hold, className: 'bg-pending-muted text-pending' },
  resolved: { label: LIFECYCLE_LABELS.resolved, className: 'bg-success/15 text-success' },
};

/**
 * CANONICAL work-status derivation — MUST mirror the BE `deriveWorkflowStatus`.
 * Derived from ONE signal, `lastReplyFromClient` (null→Open, true→In Progress,
 * false→Pending), plus the parked overlay (On-hold) and terminal (Resolved). It
 * ignores the redundant raw `status` sub-values so it can never contradict the
 * flags. Returns null for the Queue axis (filtered) — no work status.
 *
 * `needs_routing` is NOT a Queue value. It is a MARK on an otherwise ordinary thread — every
 * such row already has a department, so it never meant "unrouted", it means the router wants a
 * human to confirm. Treating it as a lane removed the thread from the board and left it in a
 * queue nobody had open, which is how a client came to search for mail that was sitting right
 * there and conclude it had never arrived. Use `getRoutingBadge` for the mark.
 */
export const deriveWorkflowStatus = (
  message: Pick<Message, 'parkedAt' | 'lastReplyFromClient'> & {
    status: Message['status'] | 'new' | 'awaiting_response' | 'client_replied';
  }
): WorkflowStatus | null => {
  const { status } = message;
  if (status === 'resolved' || status === 'closed') return 'resolved';
  if (status === 'filtered') return null; // Queue axis
  if (message.parkedAt) return 'on_hold';
  if (message.lastReplyFromClient === false) return 'pending';
  if (message.lastReplyFromClient === true) return 'in_progress';
  return 'open';
};

/**
 * Conversation status chip for the inbox cards / kanban / detail header. Same
 * derivation everywhere, so the badge always matches the column and filter.
 */
export const getStatusBadge = (
  message: Pick<Message, 'parkedAt' | 'lastReplyFromClient'> &
    Partial<Pick<Message, 'metadata'>> & {
      status: Message['status'] | 'new' | 'awaiting_response' | 'client_replied';
    }
): { label: string; className: string } | null => {
  const wf = deriveWorkflowStatus(message);
  if (!wf) return null;
  return closedStatusMeta(message) ?? WORKFLOW_STATUS_META[wf];
};

/**
 * The status label for a row with ONLY the raw `conversations.status` (Related popover's other
 * threads: no parkedAt / lastReplyFromClient), as the board's chip words it in sentence case. Reply
 * sub-values stand in for the flag; a parked thread cannot be seen and reads as its reply state,
 * not On-hold. A status with no work status (`filtered`) keeps its raw name.
 */
export const bareStatusLabel = (status: string): string => {
  const ours = ['awaiting_response', 'pending'].includes(status) ? false : null;
  const fromClient = ['client_replied', 'in_progress'].includes(status) ? true : ours;
  const badge = getStatusBadge({
    status: status as Message['status'],
    parkedAt: null,
    lastReplyFromClient: fromClient,
  });
  return badge ? sentenceCase(badge.label) : statusLabel(status);
};

/**
 * `closed` derives to the Resolved work status (it is terminal, and sits in the Resolved column),
 * but it is NOT a resolution: an agent binned it as not customer work, or it was closed another
 * way, and it is missing from the resolved count on purpose. Its chip says which, in the words the
 * action strip uses, and in the muted colour closed carries elsewhere — never Resolved's green.
 * Null for every other status.
 */
export const closedStatusMeta = (
  message: { status: string } & Partial<Pick<Message, 'metadata'>>
): { label: string; className: string } | null => {
  if (message.status !== 'closed') return null;
  const binned = notCustomerWorkMark({ metadata: message.metadata ?? undefined });
  return {
    label: binned ? LIFECYCLE_LABELS.not_customer_work : LIFECYCLE_LABELS.closed,
    className: 'bg-muted text-muted-foreground',
  };
};

/**
 * The routing mark — a SEPARATE axis from the work status, not an alternative to it.
 *
 * A thread can be awaiting routing and also be open, pending, suspicious or anything else;
 * those answer different questions. Opening the thread is what completes the routing: the
 * detail header offers the department picker and refreshes once a department is chosen.
 */
export const getRoutingBadge = (message: {
  status: Message['status'] | 'new' | 'awaiting_response' | 'client_replied';
}): { label: string; className: string } | null =>
  message.status === 'needs_routing'
    ? {
        label: QUEUE_LABELS.needs_routing,
        className: 'text-foreground border border-dashed border-border-strong',
      }
    : null;

/**
 * The suspicion MARK.
 *
 * ⛔ This exists because the thread is now SHOWN rather than hidden, and a suspicious thread
 * rendered as ordinary mail is worse than one nobody can find. It rides alongside the work
 * status badge, exactly as `getRoutingBadge` does — never instead of it.
 *
 * Reads the backend's `isSuspicious`, which is computed from the SAME predicate the
 * Suspicious chip claims rows by (`isSuspiciousQueue`). ⛔ Do NOT switch this to
 * `metadata.spamCheck.category`: that copy is FROZEN at thread creation, so a thread that
 * turns suspicious mid-thread would show up unmarked — the one case the shared predicate
 * exists for.
 *
 * An absent flag reads as "not marked": the FE can reach production before the backend that
 * sends it (see the skew note in CLAUDE.md).
 */
export const getSuspicionBadge = (message: {
  isSuspicious?: boolean;
}): { label: string; className: string } | null =>
  message.isSuspicious === true
    ? { label: QUEUE_LABELS.suspicious, className: 'bg-warning/15 text-warning' }
    : null;

/** Priority chip for the inbox cards — all four levels. */
export const getPriorityBadge = (
  priority: Message['priority']
): { label: string; className: string } | null => {
  switch (priority) {
    case 'critical':
      return { label: 'Critical', className: 'bg-destructive/15 text-destructive' };
    case 'high':
      return { label: 'High', className: 'bg-warning/15 text-warning' };
    case 'medium':
      return { label: 'Medium', className: 'bg-warning/15 text-warning' };
    case 'low':
      return { label: 'Low', className: 'bg-muted text-muted-foreground' };
    default:
      return null;
  }
};

/**
 * SLA status with the elapsed/remaining number. Returns null when there's
 * nothing to show (resolved, no target, or healthy).
 */
type SlaCard = { variant: 'breach' | 'risk'; label: string; detail: string };

/** A ticket that is done: no clock runs on it, whatever it recorded while it was open. */
export const isFinishedStatus = (status: Message['status']): boolean =>
  status === 'resolved' || status === 'closed';

/**
 * No SLA because the thread is junk — the backend's own test (`slaClockRuns` / `slaApplies` in
 * filterPredicates.ts): the newest inbound mail's category (`latestSpamCategory`) is a junk one.
 * A person's spam confirmation alone does NOT stop the clock there, so it does not here either.
 * An older backend sends no category: then the spam rule every badge uses (`isSpamThread`).
 */
const junkStopsSla = (message: Message): boolean =>
  message.latestSpamCategory !== undefined
    ? isJunkSpamCategory(message.latestSpamCategory)
    : isSpamThread(message);

/**
 * Whether an SLA clock RUNS on this thread — the one rule every SLA renderer asks.
 *
 * Mirrors the backend's `slaClockRuns` (filterPredicates.ts): no clock on a finished ticket
 * (resolved OR closed — the renderers used to check `resolved` only, so a closed ticket nobody
 * answered kept counting up in red), none on anything filtered out of the inbox, and none on
 * junk (owner decision 2026-09-24; `junkStopsSla`). The backend also skips a newest mail not
 * addressed to us (copied / not listed); this payload does not say that, so it is not mirrored.
 */
export const slaClockRuns = (message: Message): boolean =>
  !!message.slaResponseMinutes &&
  !isFinishedStatus(message.status) &&
  message.status !== 'filtered' &&
  !junkStopsSla(message);

/**
 * The SLA clock (owner 2026-11-09): from the FIRST customer message with no human reply after it
 * (`slaWaitStartedAt`, kept by the backend) — more customer messages do not move it, a bot reply
 * does not stop it. The same clock the Breached / At-risk filters, the sort and the alerts read.
 *
 * - `undefined`: the backend does not send the field (older than 0230) — callers keep the old clock.
 * - `null`: no clock running (nobody waiting, finished, spam, no SLA).
 */
export const slaWaitClock = (
  message: Message,
  nowMs: number = Date.now()
): { elapsed: number; target: number; breached: boolean; atRisk: boolean } | null | undefined => {
  if (message.slaWaitStartedAt === undefined) return undefined;
  if (!slaClockRuns(message) || !message.slaResponseMinutes || !message.slaWaitStartedAt)
    return null;
  const target = message.slaResponseMinutes;
  // Never negative: a start ahead of this browser's clock reads as "just started".
  const elapsedMs = Math.max(0, nowMs - new Date(message.slaWaitStartedAt).getTime());
  // Decided in milliseconds, as the backend's filters and alerts decide (`now > start + target`);
  // whole minutes left a thread in the Breached filter while its badge said "0m left".
  const breached = elapsedMs > target * 60_000;
  const atRisk = !breached && elapsedMs > target * 0.8 * 60_000;
  return { elapsed: Math.floor(elapsedMs / 60_000), target, breached, atRisk };
};

const replyCardText = (message: Message, nowMs: number): SlaCard | null => {
  if (!slaClockRuns(message) || !message.slaResponseMinutes) return null;
  const wait = slaWaitClock(message, nowMs);
  if (wait !== undefined) {
    if (!wait) return null;
    if (wait.breached) {
      return {
        variant: 'breach',
        label: SLA_LABELS.chip_breached,
        detail: `${formatDuration(wait.elapsed - wait.target)} over`,
      };
    }
    if (wait.atRisk) {
      return {
        variant: 'risk',
        label: SLA_LABELS.chip_at_risk,
        detail: `${formatDuration(wait.target - wait.elapsed)} left`,
      };
    }
    return null;
  }
  // We replied last → the ball is in the customer's court, so there's no SLA
  // clock on us (awaiting-response cards). Covers seed rows that never stamped
  // firstResponseAt/lastReplyAt but carry lastReplyFromClient=false.
  if (message.lastReplyFromClient === false) return null;
  const target = message.slaResponseMinutes;

  // Follow-up SLA (we already replied once; customer replied again)
  if (message.lastReplyFromClient && message.lastReplyAt) {
    const elapsed = Math.floor((nowMs - new Date(message.lastReplyAt).getTime()) / 60000);
    const breached = elapsed > target;
    const atRisk = !breached && elapsed > target * 0.8;
    if (breached) {
      return {
        variant: 'breach',
        label: SLA_LABELS.chip_breached,
        detail: `${formatDuration(elapsed - target)} over`,
      };
    }
    if (atRisk) {
      return {
        variant: 'risk',
        label: SLA_LABELS.chip_at_risk,
        detail: `${formatDuration(target - elapsed)} left`,
      };
    }
    return null;
  }

  // First-response SLA (we haven't replied yet)
  if (!message.firstResponseAt) {
    const slaStart =
      typeof (message.metadata as Record<string, unknown>)?.receivedAt === 'string'
        ? new Date((message.metadata as Record<string, unknown>).receivedAt as string)
        : new Date(message.createdAt);
    const elapsed = Math.floor((nowMs - slaStart.getTime()) / 60000);
    const breached = message.slaResponseBreached === true || elapsed > target;
    const atRisk = !breached && elapsed > target * 0.8;
    if (breached) {
      return {
        variant: 'breach',
        label: SLA_LABELS.chip_breached,
        detail: `${formatDuration(elapsed - target)} over`,
      };
    }
    if (atRisk) {
      return {
        variant: 'risk',
        label: SLA_LABELS.chip_at_risk,
        detail: `${formatDuration(target - elapsed)} left`,
      };
    }
  }
  return null;
};

/**
 * The SLA card of a thread: the worse of its two clocks (owner 2026-11-11/12) — reply, and the
 * resolution clock when the backend sends it. Breached beats at risk; on a tie the reply clock's
 * card shows. The same rule as the backend's Breached / At-risk filters.
 */
export const getSlaCardText = (message: Message, nowMs: number = Date.now()): SlaCard | null => {
  const reply = replyCardText(message, nowMs);
  const res = resolutionClock(message, slaClockRuns(message), nowMs);
  const resolution: SlaCard | null = !res
    ? null
    : res.breached
      ? {
          variant: 'breach',
          label: SLA_LABELS.chip_breached,
          detail: `${formatDuration(res.elapsed - res.target)} over to resolve`,
        }
      : res.atRisk
        ? {
            variant: 'risk',
            label: SLA_LABELS.chip_at_risk,
            detail: `${formatDuration(res.target - res.elapsed)} left to resolve`,
          }
        : null;
  if (reply?.variant === 'breach' || !resolution) return reply;
  if (resolution.variant === 'breach' || !reply) return resolution;
  return reply;
};

export type SlaInfo = {
  elapsed: number;
  target: number;
  breached: boolean;
  atRisk: boolean;
  /** The first reply is in — the number is final. */
  done: boolean;
  /** A finished ticket's history: drawn muted, with no progress bar (a bar reads as a clock). */
  record: boolean;
  barColor: string;
  colorClasses: string;
};

/**
 * The detail header's SLA chip, decided without React so it can be tested on its own.
 *
 * - Spam and filtered mail: nothing — no SLA at all (owner decision 2026-09-24).
 * - Finished (resolved / closed) and never answered: nothing. It used to fall through to the live
 *   branch and keep counting up in red after close (34 such tickets on prod, 2026-09-24).
 * - Finished and answered: the RECORD ("5h/1h missed"), muted, no bar — ODL-HR-1.
 * - Otherwise: unchanged — the recorded first reply, or the live clock.
 */
export const computeSlaInfo = (message: Message, nowMs: number = Date.now()): SlaInfo | null => {
  if (!message.slaResponseMinutes) return null;
  if (junkStopsSla(message) || message.status === 'filtered') return null;
  const finished = isFinishedStatus(message.status);
  const target = message.slaResponseMinutes;
  // A customer waiting for a person right now: the live clock from their first unanswered message,
  // whatever an earlier (or a bot's) reply recorded.
  const wait = slaWaitClock(message, nowMs);
  if (wait) return liveSlaInfo(wait.elapsed, target, wait.breached, wait.atRisk);
  if (finished && !message.firstResponseAt) return null;
  const startTime =
    typeof (message.metadata as Record<string, unknown>)?.receivedAt === 'string'
      ? new Date((message.metadata as Record<string, unknown>).receivedAt as string)
      : new Date(message.createdAt);
  if (message.firstResponseAt) {
    // The backend's recorded seconds, whenever it has them: the minutes AND "missed" from one
    // source. Computing the minutes here (arrival → first reply) while "missed" came from the
    // stored flag drew "SLA 18m/1h missed" on staging 2026-09-24.
    // Same rule as messageSLAService: Math.floor(seconds / 60) > target.
    const recorded =
      typeof message.actualResponseSeconds === 'number'
        ? Math.floor(message.actualResponseSeconds / 60)
        : null;
    const elapsed =
      recorded ??
      Math.round((new Date(message.firstResponseAt).getTime() - startTime.getTime()) / 60000);
    // A first reply dated BEFORE the clock start has no honest number. A merge that kept the newer
    // thread did this (a customer workspace, 2026-11: a negative SLA); the backend now times it from
    // the customer's first message, and until a thread is recomputed it shows nothing, not a
    // negative.
    if (elapsed < 0) return null;
    // Finished: the record's minutes AND verdict from one source (above). Open: unchanged — the
    // stored flag OR the minutes (the flag is judged in seconds, the chip in whole minutes).
    const breached =
      finished && recorded !== null
        ? recorded > target
        : message.slaResponseBreached === true || elapsed > target;
    if (finished) {
      return {
        elapsed,
        target,
        breached,
        atRisk: false,
        done: true,
        record: true,
        barColor: '',
        colorClasses: 'text-muted-foreground border-border bg-muted',
      };
    }
    return {
      elapsed,
      target,
      breached,
      atRisk: false,
      done: true,
      record: false,
      barColor: breached ? 'bg-destructive' : 'bg-success',
      colorClasses: breached
        ? 'text-destructive border-destructive-line bg-destructive-muted'
        : 'text-success border-success-line bg-success-muted',
    };
  }
  // The backend sends the wait clock and nobody is waiting: no live clock (the old fallback below
  // would count from the thread's first message).
  if (wait === null) return null;
  // Never negative: an arrival time ahead of the clock (sender skew) reads as "just arrived".
  const elapsed = Math.max(0, Math.floor((nowMs - startTime.getTime()) / 60000));
  const breached = message.slaResponseBreached === true || elapsed > target;
  return liveSlaInfo(elapsed, target, breached, !breached && elapsed > target * 0.8);
};

/** The detail header's resolution chip: the live resolution clock, or null when there is none. */
export const computeResolutionInfo = (
  message: Message,
  nowMs: number = Date.now()
): SlaInfo | null => {
  const res = resolutionClock(message, slaClockRuns(message), nowMs);
  return res ? liveSlaInfo(res.elapsed, res.target, res.breached, res.atRisk) : null;
};

/** The running clock's chip. */
const liveSlaInfo = (
  elapsed: number,
  target: number,
  breached: boolean,
  atRisk: boolean
): SlaInfo => ({
  elapsed,
  target,
  breached,
  atRisk,
  done: false,
  record: false,
  barColor: breached ? 'bg-destructive' : atRisk ? 'bg-warning' : 'bg-success',
  colorClasses: breached
    ? 'text-destructive border-destructive-line bg-destructive-muted'
    : atRisk
      ? 'text-warning border-warning-line bg-warning-muted'
      : 'text-muted-foreground border-border bg-muted',
});

type SlaTone = 'breach' | 'risk' | null;
const computeSlaTone = (message: Message): SlaTone => {
  const card = getSlaCardText(message);
  return card ? card.variant : null;
};

/**
 * AI workflow state — single chip showing where automation left the conv.
 * Distinct from risk signals (risk = something's wrong; AI state = where AI is).
 * Priority order matches the AI State filter in MessageFilters.tsx so the chip
 * label matches what filtering would surface.
 *
 * Sources (mirrors BE `aiSuggested` filter at messageFilters.ts:420 — needs
 * `metadata.suggestedAnswer != null` AND `needsHumanReview = true`):
 *   - "Needs review · draft ready" → needsHumanReview && metadata.suggestedAnswer != null
 *   - "Needs review"  → needsHumanReview (without suggested answer)
 *   - "Lead"          → thread.isLead (with optional stage)
 *   - "No reply needed" → noReplyNeededShown (the latest email; an auto-replied thread with a later
 *                         thank-you reads it, not "Auto-handled"). Its AI State filter value
 *                         `no_reply_needed` is this rule on the backend (filterPredicates.ts),
 *                         including the review and lead chips that rank above it.
 *   - "Auto-handled"  → message.botHandled (the bot_handled filter's column; metadata.autoReply.sent
 *                         for a backend that does not send it)
 */
export type AiState = {
  /** The AI filter value that lists exactly the threads showing this chip (aiStateOptions.ts). */
  value: AiStateValue;
  label: string;
  tooltip: string;
};

/**
 * The "No reply needed" chip (noReplyMarker.ts): shown while the backend's marker stands, unless
 * the row plainly says otherwise — our reply is the last word (the thread view hides its note then
 * too), the thread is finished, or a draft is stored (a stored draft replaces the marker on the
 * backend; with AI drafts off too, as the filter reads it). Read like the card's status edge
 * (getSpine): the thread's latest message, the thread's own reply flag as the fallback. The
 * backend's `no_reply_needed` AI State filter is this rule (a draft = a JSON object there).
 */
export const noReplyNeededShown = (message: Message, thread: MessageThread): boolean => {
  const metadata = message.metadata as Record<string, unknown> | undefined;
  if (!readNoReplyMarker(metadata)) return false;
  const statusMessage = thread.latestMessage ?? message;
  if (statusMessage.status === 'resolved' || statusMessage.status === 'closed') return false;
  const draft = metadata?.suggestedAnswer;
  if (typeof draft === 'object' && draft !== null) return false;
  return (statusMessage.lastReplyFromClient ?? thread.lastReplyFromClient) !== false;
};

/** The chip for a stored suggested reply on a thread not flagged for review (getAiState). */
export const suggestedReplyChip = (
  message: Message,
  thread: MessageThread,
  aiDraftsOff: boolean
): AiState | null => {
  const draft = (message.metadata as Record<string, unknown> | undefined)?.suggestedAnswer as
    | { source?: unknown; declined?: unknown; keywordRule?: { name?: unknown } }
    | null
    | undefined;
  if (typeof draft !== 'object' || draft === null) return null;
  const statusMessage = thread.latestMessage ?? message;
  if (statusMessage.status === 'resolved' || statusMessage.status === 'closed') return null;
  if ((statusMessage.lastReplyFromClient ?? thread.lastReplyFromClient) === false) return null;
  if (draft.source === 'keyword_rule') {
    const name = typeof draft.keywordRule?.name === 'string' ? draft.keywordRule.name : '';
    const rule = name ? `Keyword rule "${name}"` : 'A keyword rule';
    return draft.declined === true
      ? {
          value: 'rule_suggestion',
          label: CHIP_LABELS.rule_suggestion,
          tooltip: `${rule} may fit — the check did not confirm it. Review before sending.`,
        }
      : {
          value: 'rule_reply_ready',
          label: CHIP_LABELS.rule_reply_ready,
          tooltip: `${rule} prepared a reply — review and send.`,
        };
  }
  if (aiDraftsOff) return null;
  return {
    value: 'suggested_reply',
    label: CHIP_LABELS.suggested_reply,
    tooltip: 'AI prepared a draft reply — review and send.',
  };
};

export const getAiState = (
  message: Message,
  thread: MessageThread,
  /**
   * The workspace switched AI drafts off: a draft stored before the switch is no longer offered
   * (AiTabPanel / MessageDetail), so "AI prepared a draft — review and send" would point at
   * nothing. ⚠️ The backend's `aiSuggested` FILTER still matches these rows — the chip and the
   * filter part ways only while drafts are off.
   */
  aiDraftsOff = false
): AiState | null => {
  const meta = message.metadata as
    | {
        suggestedAnswer?: unknown;
        autoReply?: { sent?: boolean };
        leadState?: { stage?: string };
      }
    | undefined;

  if (message.needsHumanReview) {
    // WHY it needs review, in words (`needsReviewReason`); the plain "Needs review" when an
    // older backend sends no reason. Tooltip only — the card stays one short chip.
    const why = needsReviewTooltip(message.needsReviewReason);
    const hasDraft =
      !aiDraftsOff && meta?.suggestedAnswer !== null && meta?.suggestedAnswer !== undefined;
    // A flood hold names itself on the chip (owner 2026-11-13); every other reason stays short. A
    // draft stored meanwhile stays visible (review round 2): it is ready to send.
    // Partial answers name themselves too (2026-11-16): a follow-up is owed.
    const named = namedReviewReason(message);
    if (named) {
      const value: AiStateValue = `review_reason:${named}`;
      return hasDraft
        ? {
            value,
            label: `${NEEDS_REVIEW_REASON_LABELS[named]} · draft ready`,
            // A send-gate hold never invites sending the draft it held.
            tooltip: `${draftTooltipLead(named)} · ${why}`,
          }
        : { value, label: NEEDS_REVIEW_REASON_LABELS[named], tooltip: why };
    }
    if (hasDraft) {
      return {
        value: 'review_draft',
        label: CHIP_LABELS.review_draft,
        tooltip: `AI prepared a draft reply — review and send · ${why}`,
      };
    }
    return {
      value: 'review',
      label: CHIP_LABELS.review,
      tooltip: why,
    };
  }
  // A reply is waiting to be sent (owner 2026-12-01: visible in the list and kanban, not only in the
  // thread): a keyword rule's reply (Check only, or one the meaning check did not confirm) or an AI
  // draft, on a thread that is not finished and where the customer has the last word.
  const suggestion = suggestedReplyChip(message, thread, aiDraftsOff);
  if (suggestion) return suggestion;
  if (thread.isLead) {
    // "Lead", not "Qualified lead": nothing qualifies a lead before it is marked (audit
    // 2026-10-21) — the old word claimed a judgement no code makes.
    const stage = meta?.leadState?.stage;
    if (stage) {
      const stageLabel = stage.replace(/_/g, ' ');
      return {
        value: 'lead',
        label: `${CHIP_LABELS.lead} · ${stageLabel}`,
        tooltip: `Lead · stage: ${stageLabel}`,
      };
    }
    return { value: 'lead', label: CHIP_LABELS.lead, tooltip: 'Lead' };
  }
  // Before "Auto-handled": that flag stays from any EARLIER email on the thread, the marker is about
  // the customer's latest ("thanks, that worked" after an auto-reply is the common case).
  if (noReplyNeededShown(message, thread)) {
    return {
      value: 'no_reply_needed',
      label: CHIP_LABELS.no_reply_needed,
      tooltip: 'The customer only thanked or confirmed, so no AI draft was made.',
    };
  }
  // The column the "Auto-handled" filter reads (backend bot_handled; the list sends it), so chip
  // and filter are one rule (review of #980); the metadata for a backend that does not send it.
  if (message.botHandled ?? meta?.autoReply?.sent) {
    return {
      value: 'bot_handled',
      label: CHIP_LABELS.bot_handled,
      tooltip: 'AI sent an automated reply',
    };
  }
  return null;
};

/**
 * Risk signals ordered by severity. Highest is rendered as the visible chip,
 * the rest collapse into a `+N` overflow with a tooltip listing them.
 *
 * needsHumanReview is intentionally absent — it belongs in the AI state chip
 * cluster (see getAiState). Including it both places would double-count.
 */
type RiskSignal = {
  key: string;
  label: string;
  tone: 'breach' | 'risk';
  tooltip: string;
};

export const getRiskSignals = (message: Message): RiskSignal[] => {
  const signals: RiskSignal[] = [];

  if (isSpamThread(message)) {
    /**
     * SP-D1: whether a PERSON has agreed is a different fact from the system's verdict, and it is
     * what the two halves of the Spam queue partition on. Saying it on the card is what stops two
     * agents opening the same thread to decide the same thing.
     */
    const confirmedAt = message.spamConfirmedAt;
    signals.push({
      key: 'spam',
      label: confirmedAt ? QUEUE_LABELS.spam_confirmed : QUEUE_LABELS.spam,
      tone: 'breach',
      tooltip: confirmedAt
        ? `Confirmed as spam by an agent on ${new Date(confirmedAt).toLocaleDateString()}`
        : 'Marked as spam by the filter — nobody has confirmed it yet',
    });
  } else if (
    typeof message.isSuspicious === 'boolean'
      ? isSuspiciousThread(message)
      : getSpamCheck(message)?.category === 'suspicious'
  ) {
    // The backend's Suspicious flag (the newest inbound verdict or an agent's mark). An older
    // backend sends none: the first mail's category, with no status gate, as the card always read it.
    signals.push({
      key: 'suspicious',
      label: 'Suspicious',
      tone: 'risk',
      tooltip: 'Suspicious sender / content',
    });
  }

  // A dismissed contradiction is no contradiction (`dismissedAt`, 2026-10-21).
  const contradiction = hasActiveContradiction(
    message.metadata?.contradictionCheck as ContradictionCheckMetadata | undefined
  );
  if (contradiction) {
    signals.push({
      key: 'contradiction',
      label: CHIP_LABELS.contradiction,
      tone: 'risk',
      tooltip: 'Contradicts a previous statement',
    });
  }

  const analysis = message.metadata?.analysis as { needsMoreInfo?: boolean } | undefined;
  // A finished thread asks nobody for anything: an automatic reply that resolved it left the
  // analysis flag behind, and the card went on saying "Needs info" in the risk tone.
  if (analysis?.needsMoreInfo && !isFinishedStatus(message.status)) {
    signals.push({
      key: 'needs-info',
      label: CHIP_LABELS.needs_info,
      tone: 'risk',
      tooltip: 'AI flagged as needing more information',
    });
  }

  const unusual = (message.metadata?.attachmentsAnalyzed as MessageAttachmentsAnalyzed | undefined)
    ?.hasUnusualAttachments;
  if (unusual) {
    signals.push({
      key: 'unusual',
      label: 'Unusual',
      tone: 'risk',
      tooltip: 'Unusual attachments for this workspace',
    });
  }

  return signals;
};

/**
 * Direction text for the list view. Kanban uses an arrow icon for the same
 * signal (`thread.lastReplyFromClient`). Tri-state: null when there's no
 * signal yet (single-message thread, no reply history).
 */
export const getDirectionText = (
  thread: MessageThread
): { text: string; tone: 'pending' | 'waiting' | 'new' } | null => {
  if (thread.lastReplyFromClient === true) {
    return { text: 'they replied', tone: 'pending' };
  }
  if (thread.lastReplyFromClient === false) {
    return { text: 'pending', tone: 'waiting' };
  }
  if (thread.messageCount <= 1) {
    return { text: 'new', tone: 'new' };
  }
  return null;
};

/**
 * Pick a stable color from a small palette by hashing the input. Used for
 * assignee avatars when no explicit color is available.
 */
const AVATAR_PALETTE = [
  'bg-primary',
  'bg-success',
  'bg-warning',
  'bg-violet-500',
  'bg-destructive',
  'bg-cyan-500',
  'bg-fuchsia-500',
  'bg-teal-500',
];

export const getAvatarColor = (name: string | null | undefined): string => {
  if (!name) return 'bg-muted-foreground';
  let hash = 0;
  for (let idx = 0; idx < name.length; idx++) {
    hash = (hash * 31 + name.charCodeAt(idx)) | 0;
  }
  return AVATAR_PALETTE[Math.abs(hash) % AVATAR_PALETTE.length] ?? 'bg-muted-foreground';
};

// Hex equivalents of AVATAR_PALETTE for label creation. The BE requires a hex
// color on POST /api/labels; inline label creation picks a deterministic color
// by hashing the label name so the same name always gets the same color
// (consistent across pickers + sessions before the user recolors).
const LABEL_PALETTE_HEX = [
  '#3b82f6', // blue-500
  '#10b981', // emerald-500
  '#f59e0b', // amber-500
  '#8b5cf6', // violet-500
  '#f43f5e', // rose-500
  '#06b6d4', // cyan-500
  '#d946ef', // fuchsia-500
  '#14b8a6', // teal-500
];

export const hashNameToLabelColor = (name: string): string => {
  let hash = 0;
  for (let idx = 0; idx < name.length; idx++) {
    hash = (hash * 31 + name.charCodeAt(idx)) | 0;
  }
  return LABEL_PALETTE_HEX[Math.abs(hash) % LABEL_PALETTE_HEX.length] ?? '#6b7280';
};

export const hasAttachments = (message: Message): boolean => hasMessageAttachments(message);

/** Tooltip body listing overflow signals (used by the `+N` chip). */
export const renderOverflowTooltip = (signals: RiskSignal[]): ReactNode => (
  <ul className="space-y-0.5 text-left">
    {signals.map((signal) => (
      <li key={signal.key}>{signal.label}</li>
    ))}
  </ul>
);
