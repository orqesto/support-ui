import { THREAD_MARK_LABELS } from '@/lib/threadStateLabels';
import { CHIP_LABELS } from './signalLabels';
import { Paperclip, ShieldX, AlertTriangle, BellRing, BookOpen } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Tooltip } from '@/components/ui/Tooltip';
import {
  hasMessageAttachments,
  getSpamCheck,
  getFilteredCategoryLabel,
  hasNewestSpamCategory,
  humanizeSignalFlag,
  isSuspiciousThread,
  newestSpamCategory,
} from '@/lib/messageHelpers';
import { formatDuration } from '@/lib/utils';
import { isJunkSpamCategory, isSpamThread } from '@/lib/spamVerdict';
import type { Message } from '@/types';
import type { ContradictionCheckMetadata, MessageAttachmentsAnalyzed } from '@/types/ai';
import {
  getRiskSignals,
  computeResolutionInfo,
  getSlaCardText,
  renderOverflowTooltip,
  slaClockRuns,
  slaWaitClock,
} from './inboxCardHelpers';
import { hasActiveContradiction, needsReviewReasonLabel, needsReviewTooltip } from './aiFlagCopy';
import { FIT_BOX, SEGMENT_PILL } from './chipFit';

type Props = {
  message: Message;
  size?: 'sm' | 'md';
  /**
   * `card` mode: collapse to a single top-severity badge + `+N` overflow chip
   *   (used by MessageListItem + KanbanCard, where badge clutter is the enemy).
   * `full` mode (default): render every applicable badge — used in the message
   *   detail view and any other surface that needs the full signal cluster.
   */
  mode?: 'card' | 'full';
};

/**
 * The spam badge's label. With the backend's `latestSpamCategory` (the newest classified mail's,
 * falling back to the first mail's copy): a junk category names itself ("Spam", "Invalid
 * Response"); anything else — promotional, transactional, suspicious, legitimate, none — reads
 * plain "Spam": the thread IS spam, and a non-spam label on a spam badge says the opposite. A
 * thread a person confirmed reads "Spam · confirmed" whatever the category. An older backend sends no category: the first
 * mail's names the verdict only when that mail was spam too.
 */
const spamBadgeLabel = (message: Message, spamCheck: ReturnType<typeof getSpamCheck>): string => {
  // A person's confirmation is the fact this row states first, as the header and the card do.
  if (message.spamConfirmedAt) return 'Spam · confirmed';
  if (!hasNewestSpamCategory(message)) {
    const first = spamCheck?.isSpam === true ? spamCheck.category : undefined;
    return first && first !== 'legitimate' ? getFilteredCategoryLabel(first) : 'Spam';
  }
  const category = newestSpamCategory(message);
  const named = isJunkSpamCategory(category) ? getFilteredCategoryLabel(category) : 'Spam';
  const label = named === 'Filtered' ? 'Spam' : named;
  return label;
};

export const MessageSignalBadges = ({ message, size = 'md', mode = 'full' }: Props) => {
  const ic = size === 'sm' ? 'w-2.5 h-2.5' : 'w-4 h-4';
  const bc = size === 'sm' ? 'flex gap-1 items-center h-5 px-1.5' : 'flex gap-1 items-center';

  if (mode === 'card') {
    return <CardModeBadges message={message} size={size} />;
  }

  const spamCheck = getSpamCheck(message);
  const hasAttachments = hasMessageAttachments(message);
  const analysis = message.metadata?.analysis as { needsMoreInfo?: boolean } | undefined;

  const renderSla = () => {
    if (!slaClockRuns(message) || !message.slaResponseMinutes) return null;
    const target = message.slaResponseMinutes;

    // The clock from the customer's first unanswered message (backend 0230) — the one the
    // Breached filter, the sort and the alerts read. The branches below are for an older backend.
    // Both clocks read at ONE time, so they cannot disagree about the same moment.
    const now = Date.now();
    const wait = slaWaitClock(message, now);
    // The resolution clock (backend 0238): shown when it is the worse of the two.
    const res = computeResolutionInfo(message, now);
    const resolutionBadge =
      res && (res.breached || res.atRisk) ? (
        <Tooltip
          content={`Resolution ${res.breached ? 'breached' : 'at risk'} · target ${formatDuration(res.target)} · open ${formatDuration(res.elapsed)}`}
          size="sm"
        >
          <Badge variant={res.breached ? 'danger' : 'warning'} className={bc}>
            <AlertTriangle className={ic} />
            SLA
          </Badge>
        </Tooltip>
      ) : null;
    if (wait !== undefined) {
      if (!wait) return resolutionBadge;
      if (wait.breached)
        return (
          <Tooltip
            content={`SLA breached · target ${formatDuration(target)} · customer waiting ${formatDuration(wait.elapsed)}`}
            size="sm"
          >
            <Badge variant="danger" className={bc}>
              <AlertTriangle className={ic} />
              SLA
            </Badge>
          </Tooltip>
        );
      if (res?.breached) return resolutionBadge;
      if (wait.atRisk)
        return (
          <Tooltip
            content={`SLA at risk · target ${formatDuration(target)} · ${formatDuration(target - wait.elapsed)} remaining`}
            size="sm"
          >
            <Badge variant="warning" className={bc}>
              <AlertTriangle className={ic} />
              SLA
            </Badge>
          </Tooltip>
        );
      return resolutionBadge;
    }

    if (message.lastReplyFromClient && message.lastReplyAt) {
      const elapsed = Math.floor((Date.now() - new Date(message.lastReplyAt).getTime()) / 60000);
      const breached = elapsed > target;
      const atRisk = !breached && elapsed > target * 0.8;
      if (breached)
        return (
          <Tooltip
            content={`Follow-up SLA breached · target ${formatDuration(target)} · elapsed ${formatDuration(elapsed)}`}
            size="sm"
          >
            <Badge variant="danger" className={bc}>
              <AlertTriangle className={ic} />
              SLA
            </Badge>
          </Tooltip>
        );
      if (atRisk)
        return (
          <Tooltip
            content={`Follow-up SLA at risk · target ${formatDuration(target)} · ${formatDuration(target - elapsed)} remaining`}
            size="sm"
          >
            <Badge variant="warning" className={bc}>
              <AlertTriangle className={ic} />
              SLA
            </Badge>
          </Tooltip>
        );
      return null;
    }

    if (!message.firstResponseAt) {
      if (message.lastReplyFromClient === false && message.lastReplyAt) return null;
      const slaStart =
        typeof (message.metadata as Record<string, unknown>)?.receivedAt === 'string'
          ? new Date((message.metadata as Record<string, unknown>).receivedAt as string)
          : new Date(message.createdAt);
      const elapsed = Math.floor((Date.now() - slaStart.getTime()) / 60000);
      const breached = message.slaResponseBreached === true || elapsed > target;
      const atRisk = !breached && elapsed > target * 0.8;
      if (breached)
        return (
          <Tooltip
            content={`SLA breached · target ${formatDuration(target)} · elapsed ${formatDuration(elapsed)}`}
            size="sm"
          >
            <Badge variant="danger" className={bc}>
              <AlertTriangle className={ic} />
              SLA
            </Badge>
          </Tooltip>
        );
      if (atRisk)
        return (
          <Tooltip
            content={`SLA at risk · target ${formatDuration(target)} · ${formatDuration(target - elapsed)} remaining`}
            size="sm"
          >
            <Badge variant="warning" className={bc}>
              <AlertTriangle className={ic} />
              SLA
            </Badge>
          </Tooltip>
        );
    }
    return null;
  };

  return (
    <>
      {message.needsHumanReview && (
        <Tooltip content={needsReviewTooltip(message.needsReviewReason)} size="sm">
          <Badge variant="warning" className={bc}>
            <BellRing className={ic} />
            {CHIP_LABELS.review}
            {/* The reason as a short suffix on the full-size badge only; the small one keeps
                it in the tooltip. Absent/unknown reason ⇒ the plain badge, as before. (Every
                small caller renders card mode, where the card shows the backend's next-step chip.) */}
            {size !== 'sm' && needsReviewReasonLabel(message.needsReviewReason) && (
              <span className="font-normal opacity-80">
                · {needsReviewReasonLabel(message.needsReviewReason)}
              </span>
            )}
          </Badge>
        </Tooltip>
      )}
      {isSpamThread(message) && (
        /*
          ⚠️ THE LABEL AND THE REASONS COME FROM DIFFERENT PLACES NOW. Whether the thread is spam
          is the LANE's answer (`isSpam`, resolved from the newest inbound event); the red flags
          and the category are only ever in the FROZEN `metadata.spamCheck`. A thread that turned
          spam mid-thread has the first and not the second, so both fall back rather than render
          "undefined" or crash — which is what `spamCheck.redFlags` did before this guard.
        */
        <Tooltip
          content={
            // The first mail's red flags explain that mail: with the newest mail's category
            // known, the tooltip says only what the badge says.
            hasNewestSpamCategory(message)
              ? spamBadgeLabel(message, spamCheck)
              : spamCheck?.redFlags?.length
                ? `Spam: ${spamCheck.redFlags.map(humanizeSignalFlag).join(', ')}`
                : 'Marked as spam'
          }
          size="sm"
        >
          <Badge variant="danger" className={bc}>
            <ShieldX className={ic} />
            {spamBadgeLabel(message, spamCheck)}
          </Badge>
        </Tooltip>
      )}
      {/* A thread the LANE calls spam is not also shown as merely suspicious. */}
      {/* Suspicious as the header reads it: the backend's flag (a follow-up's verdict), else the
          conversation's own category (isSuspiciousThread). */}
      {!isSpamThread(message) && isSuspiciousThread(message) && (
        <Tooltip
          content={
            spamCheck?.redFlags?.length
              ? `Suspicious: ${spamCheck.redFlags.map(humanizeSignalFlag).join(', ')}`
              : 'Flagged as suspicious by spam filter'
          }
          size="sm"
        >
          <Badge variant="warning" className={bc}>
            <AlertTriangle className={ic} />
            Suspicious
          </Badge>
        </Tooltip>
      )}
      {hasActiveContradiction(
        message.metadata?.contradictionCheck as ContradictionCheckMetadata | undefined
      ) && (
        <Tooltip content="Contradicts previous statement" size="sm">
          <Badge variant="warning" className={bc}>
            <AlertTriangle className={ic} />
            Contradiction
          </Badge>
        </Tooltip>
      )}
      {(message.metadata?.attachmentsAnalyzed as MessageAttachmentsAnalyzed | undefined)
        ?.hasUnusualAttachments && (
        <Tooltip
          content={`${(message.metadata?.attachmentsAnalyzed as MessageAttachmentsAnalyzed).count} attachment(s), some unusual for this workspace`}
          size="sm"
        >
          <Badge variant="warning" className={bc}>
            <AlertTriangle className={ic} />
            <Paperclip className={ic} />
            Unusual
          </Badge>
        </Tooltip>
      )}
      {/* Not on a finished thread, like the card's own signal (getRiskSignals). */}
      {analysis?.needsMoreInfo && message.status !== 'resolved' && message.status !== 'closed' && (
        <Tooltip content="AI flagged as needing more information" size="sm">
          <Badge variant="warning" className={bc}>
            <AlertTriangle className={ic} />
            {CHIP_LABELS.needs_info}
          </Badge>
        </Tooltip>
      )}
      {renderSla()}
      {hasAttachments && (
        <Tooltip content={`${message.attachmentCount ?? 0} attachment(s)`} size="sm">
          <Badge variant="default" className={bc}>
            <Paperclip className={ic} />
            {message.attachmentCount ?? 0}
          </Badge>
        </Tooltip>
      )}
      {(message.metadata as { isFromKBSource?: boolean })?.isFromKBSource && (
        <Tooltip content="Thread from a knowledge base source" size="sm">
          <Badge
            variant="default"
            className={`text-muted-foreground bg-muted ${bc} hover:bg-muted`}
          >
            <BookOpen className={ic} />
            {THREAD_MARK_LABELS.from_kb}
          </Badge>
        </Tooltip>
      )}
      {message.status === 'resolved' && (
        <Tooltip content="Thread resolved" size="sm">
          <Badge className="text-success-foreground bg-success hover:bg-success/90">✓ Resolved</Badge>
        </Tooltip>
      )}
    </>
  );
};

/**
 * The SLA / risk pill: warning icon, label, and (SLA) the "· 3d 7h over" detail. Built as
 * SEGMENTS (chipFit.ts): each part carries the chip's colour, rounded at both ends, and each
 * later part tucks 16px under the one before it — drawn above it (z-index), whose round end
 * hides the later part's square start; 14px of left padding keeps the 4px gap between texts. So
 * the colour covers exactly the parts that show: once the label has wrapped away the pill is its
 * icon, not the box's width. The backgrounds are opaque, so the overlaps do not darken.
 */
const AlertPill = ({
  tone,
  size,
  label,
  detail,
}: {
  tone: 'breach' | 'risk';
  size: 'sm' | 'md';
  label: string;
  detail?: string;
}) => {
  const sm = size === 'sm';
  const seg = `${sm ? 'h-5 leading-5' : 'h-6 leading-6'} rounded-full ${
    tone === 'breach' ? 'bg-destructive-muted' : 'bg-warning-muted'
  }`;
  // A text part: at least ~3.5em of text (plus its padding) or it wraps away; then it widens.
  const text = `relative -ml-4 truncate max-w-max ${
    sm ? 'pl-[14px] pr-1.5 basis-[calc(3.5em+20px)]' : 'pl-4 pr-2 basis-[calc(3.5em+24px)]'
  } ${seg}`;
  return (
    <Badge
      variant={tone === 'breach' ? 'danger' : 'warning'}
      className={`${SEGMENT_PILL} bg-transparent p-0 ${sm ? 'h-5 min-w-[22px] text-[11px]' : 'h-6 min-w-[32px] text-xs'}`}
    >
      <span
        className={`relative z-[3] flex items-center shrink-0 ${sm ? 'px-1.5' : 'px-2'} ${seg}`}
      >
        <AlertTriangle className={sm ? 'w-2.5 h-2.5' : 'w-4 h-4'} />
      </span>
      {/* The label widens before the detail does (grow 1000 vs 1). */}
      <span className={`z-[2] font-semibold grow-[1000] ${text}`}>{label}</span>
      {detail && (
        <span className={`z-[1] grow ${text}`}>
          <span className="opacity-80">· {detail}</span>
        </span>
      )}
    </Badge>
  );
};

/**
 * Card-mode rendering: at most one severity badge (SLA when applicable, then
 * the top risk signal) plus a `+N` overflow chip when other risk signals are
 * hidden. Category, bot, labels, KB, resolved are explicitly excluded — they
 * either fold into other tier-2 surfaces on the card (KB, labels) or live in
 * the detail view (category, bot).
 */
const CardModeBadges = ({ message, size }: { message: Message; size: 'sm' | 'md' }) => {
  // The pill's height, padding and type; the box it sits in.
  const slaPad = size === 'sm' ? 'h-5 py-0 px-1.5 text-[11px]' : 'h-6 py-0 px-2 text-xs';
  const lead = size === 'sm' ? 'leading-5' : 'leading-6';
  const box = size === 'sm' ? FIT_BOX : `${FIT_BOX} h-6`;

  const sla = getSlaCardText(message);
  const risks = getRiskSignals(message);

  // Determine the single top alert + overflow. A Spam / Suspicious warning wins: it is the card's
  // ONE suspicion pill (the separate mark left the card, D-16), and a suspicious thread shown as
  // ordinary mail is worse than a hidden one. The SLA stays visible in the spine's colour and the
  // `+N`. Otherwise SLA wins when present (it's the most actionable single fact on the card).
  let top: { kind: 'sla'; sla: NonNullable<typeof sla> } | { kind: 'risk'; risk: (typeof risks)[number] } | null =
    null;
  let overflow: typeof risks = [];
  const warning = risks[0]?.key === 'spam' || risks[0]?.key === 'suspicious' ? risks[0] : null;
  if (warning) {
    top = { kind: 'risk', risk: warning };
    const slaEntry = sla
      ? [
          {
            key: 'sla',
            label: `SLA ${sla.label.toLowerCase()}`,
            tone: sla.variant === 'breach' ? ('breach' as const) : ('risk' as const),
            tooltip: sla.detail,
          },
        ]
      : [];
    overflow = [...slaEntry, ...risks.slice(1)];
  } else if (sla) {
    top = { kind: 'sla', sla };
    overflow = risks;
  } else if (risks[0]) {
    top = { kind: 'risk', risk: risks[0] };
    overflow = risks.slice(1);
  }

  if (!top) return null;

  return (
    <>
      {/* One line at its own height, never outside its box (chipFit.ts). As the room shrinks
          the SLA chip gives up, in order: the "· 3d 7h over" detail (shortened, then gone),
          the "Breached"/"At risk" label (shortened, then gone) — leaving the warning icon in
          the chip's colour, sized to the icon — and only when even the icon does not fit, the
          chip. The tooltip has the full text. */}
      {top.kind === 'sla' && (
        <Tooltip
          content={`SLA ${top.sla.label.toLowerCase()} · ${top.sla.detail}`}
          size="sm"
          className={box}
        >
          <AlertPill
            tone={top.sla.variant === 'breach' ? 'breach' : 'risk'}
            size={size}
            label={top.sla.label}
            detail={top.sla.detail}
          />
        </Tooltip>
      )}
      {top.kind === 'risk' && (
        <Tooltip content={top.risk.tooltip} size="sm" className={box}>
          <AlertPill
            tone={top.risk.tone === 'breach' ? 'breach' : 'risk'}
            size={size}
            label={top.risk.label}
          />
        </Tooltip>
      )}
      {/* "+N" is whole or hidden: it wraps out of its box when the box is narrower. */}
      {overflow.length > 0 && (
        <Tooltip content={renderOverflowTooltip(overflow)} size="sm" className={box}>
          <Badge
            variant="secondary"
            className={`inline-flex items-center shrink-0 whitespace-nowrap ${slaPad} ${lead} font-semibold`}
          >
            +{overflow.length}
          </Badge>
        </Tooltip>
      )}
    </>
  );
};
