import { AlertTriangle } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Tooltip } from '@/components/ui/Tooltip';
import type { Message } from '@/types';
import { getRiskSignals, getSlaCardText, renderOverflowTooltip } from './inboxCardHelpers';
import { FIT_BOX, SEGMENT_PILL } from './chipFit';

type Props = {
  message: Message;
  size?: 'sm' | 'md';
};

/**
 * The signal badges of a thread row and a board card: at most one severity badge plus a `+N`
 * overflow chip (CardModeBadges). The thread view draws its own (the header chip row).
 */
export const MessageSignalBadges = ({ message, size = 'md' }: Props) => (
  <CardModeBadges message={message} size={size} />
);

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
