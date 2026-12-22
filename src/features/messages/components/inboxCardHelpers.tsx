import { LIFECYCLE_LABELS, QUEUE_LABELS, SLA_LABELS } from '@/lib/threadStateLabels';
import type { ReactNode } from 'react';
import type { Message } from '@/types';
import type { MessageThread } from '@/services/message.service';
import { getSpamCheck, hasMessageAttachments, isSuspiciousThread } from '@/lib/messageHelpers';
import { isJunkSpamCategory, isSpamThread } from '@/lib/spamVerdict';
import { formatDuration } from '@/lib/utils';
import type { ContradictionCheckMetadata, MessageAttachmentsAnalyzed } from '@/types/ai';
import { CHIP_LABELS } from './signalLabels';
import { notCustomerWorkMark } from './notCustomerWork';
import { hasActiveContradiction } from './aiFlagCopy';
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

  // Closed (and not-customer-work) wears a grey chip, "never Resolved's green" (closedStatusMeta),
  // so its edge is calm too — not the green `deriveWorkflowStatus`'s `resolved` would give it.
  const status = rowStatusOf(thread.latestMessage ?? message, thread);
  if (status === 'closed') return 'calm';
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
 * false→Pending), plus the parked overlay (On hold) and terminal (Resolved). It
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
 * What one status rule reads off a thread row: its latest message's status and hold, and whose
 * turn it is — the latest message's flag, else the thread's (D-12). The chip, the spine, the
 * table cell and the status sections all read THIS, so they cannot disagree on a row whose latest
 * message carries no flag.
 */
export const threadStatusInput = (
  message: Pick<Message, 'status' | 'parkedAt' | 'lastReplyFromClient'> &
    Partial<Pick<Message, 'metadata'>>,
  thread: Pick<MessageThread, 'lastReplyFromClient'>
) => ({
  status: message.status,
  parkedAt: message.parkedAt,
  lastReplyFromClient: message.lastReplyFromClient ?? thread.lastReplyFromClient,
  metadata: message.metadata,
});

/** The status chip of a thread row (list card): `getStatusBadge` on `threadStatusInput`. */
export const threadStatusBadge = (
  message: Parameters<typeof threadStatusInput>[0],
  thread: Parameters<typeof threadStatusInput>[1]
) => getStatusBadge(threadStatusInput(message, thread));

/**
 * A row's status as the table cell, the status sections and the spine show it: the work status,
 * except that `closed` stays `closed` — it derives to the Resolved work status, but it is not a
 * resolution and never reads "Resolved" (D-11; closedStatusMeta words it).
 */
export type RowStatus = WorkflowStatus | 'closed';
export const rowStatusOf = (
  message: Parameters<typeof threadStatusInput>[0],
  thread: Parameters<typeof threadStatusInput>[1]
): RowStatus | null =>
  message.status === 'closed' ? 'closed' : deriveWorkflowStatus(threadStatusInput(message, thread));

/**
 * The status label for a row with only the raw `conversations.status` and its hold (Related
 * popover's other threads: no lastReplyFromClient), as the board's chip words it in sentence case.
 * Reply sub-values stand in for the flag. A parked thread reads On hold, as on its own card (D-13):
 * a park keeps the raw reply state and stamps `parkedAt`. A status with no work status
 * (`filtered`) keeps its raw name.
 */
export const bareStatusLabel = (status: string, parkedAt: string | null = null): string => {
  const ours = ['awaiting_response', 'pending'].includes(status) ? false : null;
  const fromClient = ['client_replied', 'in_progress'].includes(status) ? true : ours;
  const badge = getStatusBadge({
    status: status as Message['status'],
    parkedAt,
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
 * - Open, answered, and nobody waiting (the backend's wait clock is null): the same record (D-20).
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
    // Finished, or nobody waiting on an open thread (the backend sends the wait clock and it is
    // null): the number is history. The card shows no pill and the Breached filter leaves the
    // thread out, so the header does not raise it in red either (D-20) — it reads as a record.
    if (finished || wait === null) {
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
 * Risk signals ordered by severity. Highest is rendered as the visible chip,
 * the rest collapse into a `+N` overflow with a tooltip listing them.
 *
 * needsHumanReview is intentionally absent — it is the next-step chip's ("Needs review",
 * nextStepChip). Including it both places would double-count.
 */
type RiskSignal = {
  key: string;
  label: string;
  tone: 'breach' | 'risk';
  tooltip: string;
};

/** The spam / suspicious pill: the served `warning`, else (an older backend) today's rule. */
/**
 * The thread's spam warning — the ONE rule the card, the filter and the thread header read
 * (D-14): the backend's served `warning` when it sends the field; an older backend, the spam
 * verdict (`isSpamThread`) and the suspicious one. Never "filtered" alone: that status also holds
 * Not analysed, Archived and our own outbound echoes.
 */
export const threadWarning = (message: Message): 'spam' | 'suspicious' | null => {
  const served = message.warning;
  if (served !== undefined) return served === 'spam' || served === 'suspicious' ? served : null;
  if (isSpamThread(message)) return 'spam';
  const suspicious =
    typeof message.isSuspicious === 'boolean'
      ? isSuspiciousThread(message)
      : getSpamCheck(message)?.category === 'suspicious';
  return suspicious ? 'suspicious' : null;
};

const warningSignal = (message: Message): RiskSignal | null => {
  const warning = threadWarning(message);
  if (warning === 'spam') {
    /**
     * SP-D1: whether a PERSON has agreed is a different fact from the system's verdict, and it is
     * what the two halves of the Spam queue partition on. Saying it on the card is what stops two
     * agents opening the same thread to decide the same thing.
     */
    const confirmedAt = message.spamConfirmedAt;
    return {
      key: 'spam',
      label: confirmedAt ? QUEUE_LABELS.spam_confirmed : QUEUE_LABELS.spam,
      tone: 'breach',
      tooltip: confirmedAt
        ? `Confirmed as spam by an agent on ${new Date(confirmedAt).toLocaleDateString()}`
        : 'Marked as spam by the filter — nobody has confirmed it yet',
    };
  }
  return warning === 'suspicious'
    ? {
        key: 'suspicious',
        label: QUEUE_LABELS.suspicious,
        tone: 'risk',
        tooltip: 'Suspicious sender / content',
      }
    : null;
};

/**
 * The card's risk facts (thread signals design 2026-12-22 §3.2), most severe first: the spam
 * warning, Contradiction, Unusual attachments. The SLA pill is apart (getSlaCardText). The next
 * step (Needs review …) is the chip, not a fact; "Needs info" is no card signal any more (it is
 * in the thread's AI tab).
 *
 * Spam / Suspicious and Contradiction are the backend's served values. Where an older backend
 * sends none, today's rule stands for these two only: a risk must not vanish in the skew window.
 */
export const getRiskSignals = (message: Message): RiskSignal[] => {
  const signals: RiskSignal[] = [];

  const warning = warningSignal(message);
  if (warning) signals.push(warning);

  // A dismissed contradiction is no contradiction (`dismissedAt`, 2026-10-21).
  const contradiction =
    typeof message.contradiction === 'boolean'
      ? message.contradiction
      : hasActiveContradiction(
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
