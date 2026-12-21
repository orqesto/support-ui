/* eslint-disable max-lines -- two layouts of one row (comfortable card, compact line) share
   every derived value; splitting them would duplicate the derivations, which is how two list
   rows end up disagreeing about the same thread. */
import { QUEUE_LABELS, THREAD_MARK_LABELS } from '@/lib/threadStateLabels';
import { memo, useState } from 'react';
import {
  keepOpenTabOnDoubleClick,
  noteOpenTabClick,
  threadTabKey,
  openInNewTabOnMiddleClick,
} from '@/components/shared/openTabs';
import { Checkbox } from '@/components/ui/Checkbox';
import {
  BookOpen,
  Check,
  Copy,
  Mail,
  MailOpen,
  MessagesSquare,
  Paperclip,
  Ticket,
} from 'lucide-react';
import type { MouseEvent as ReactMouseEvent, ReactNode } from 'react';
import { messageService, type MessageThread } from '@/services/message.service';
import { ticketChip } from './ticketChip';
import { ReceivedAtAddresses } from './ReceivedAtAddresses';
import { Tooltip } from '@/components/ui/Tooltip';
import { useDepartments } from '@/hooks/useDepartments';
import { useTeamsEnabled } from '@/hooks/useTeamsEnabled';
import { useCurrentOrgCode } from '@/hooks/useCurrentOrgCode';
import { getChannelIcon, formatConvId, getConvUrlId, isTriageMessage } from '@/lib/messageHelpers';
import { logger } from '@/lib/logger';
import { SPAM_LOG_CARD_COPY } from '@/lib/spamLogCardCopy';
import { Highlight } from '@/components/ui/Highlight';
import { previewText } from '@/lib/stripHtml';
import { cn, formatAge, formatDate, safeCssColor } from '@/lib/utils';
import { FIT_BOX, TEXT_PILL } from './chipFit';
import { HEADER_CHIP, HEADER_LEAD, HEADER_SENDER, HEADER_TEAM, HeaderWhen } from './headerFit';
import { Card, CardContent } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { DepartmentBadge } from './DepartmentBadge';
import { MessageSignalBadges } from './MessageSignalBadges';
import { SignalMarks } from './SignalMarks';
import { RowAssignee } from './RowAssignee';
import { isFromPortal } from './isFromPortal';
import { RowPresence } from '../presence/RowPresence';
import type { ListDensity } from './useListPresentation';
import { useAiDraftsOff } from '@/features/settings/shell';
import {
  SELECT_GROUP_CLASS,
  TOUCH_PRESS_GUARD_CLASS,
  SELECT_ID_ATTRIBUTE,
  isRangeClick,
  selectBoxRevealClass,
  type ToggleSelected,
} from './bulk/selectMode';
import { useLongPress } from './bulk/useLongPress';
import {
  SPINE_BG,
  getAiState,
  getPriorityBadge,
  getSpine,
  getRoutingBadge,
  getSuspicionBadge,
  getStatusBadge,
  hasAttachments,
  deriveWorkflowStatus,
} from './inboxCardHelpers';
import { PriorityIcon } from '@/features/tickets/shell';
import { envelopeBadge, eventEnvelope } from '@/lib/messageEnvelope';
import {
  fitClass,
  threadTableGrid,
  ThreadStatusCell,
  type TableFit,
} from './list/threadTableParts';
import { senderLabel, shownSender } from '@/lib/visitorEmail';

type MessageListItemProps = {
  thread: MessageThread;
  onOpen: (thread: MessageThread) => void;
  /**
   * After a read/unread toggle the server accepted: the new state and the row, so the list can
   * patch the row instead of reading the page again.
   */
  onReadChanged?: (isRead: boolean, thread: MessageThread) => void;
  /** Bulk selection — same contract as the kanban card. Absent = no checkbox. */
  selected?: boolean;
  onToggleSelected?: ToggleSelected;
  /**
   * Something is selected somewhere in the list: every row shows its box, not just the hovered
   * or focused one (owner, 2026-09-28). False = boxes appear on hover / keyboard focus only.
   */
  selectMode?: boolean;
  /**
   * Messages list v2. `comfortable` is the card per thread staging always drew; `compact` is
   * one ruled line per thread — identity · subject + preview · signals · assignee · age — for
   * agents who scan a long queue. Same data, same actions, same order of precedence.
   */
  density?: ListDensity;
  /** The thread open in the split pane — the row shows it is the one being read. */
  current?: boolean;
  /**
   * Table rows only: how the table fits a measured column (the split pane) — two-line, the md
   * columns, or the xl columns with signals. Unset: the window breakpoints decide (full width).
   */
  fit?: TableFit;
  /** The typed search as the backend read it: marked in the sender, subject and preview. */
  highlightTerms?: readonly string[];
  /** Opened, its full record still on the way: the row says it is busy (aria-busy). */
  pending?: boolean;
};

/**
 * The table row's signal cell: two chips at most, on ONE 20px line. Each chip sits in a FIT_BOX
 * (chipFit.ts) at its full width or the cell's, whichever is less. Line breaking measures those
 * widths, so a second chip shows only when it fits WHOLE beside the first at the first's full
 * width; otherwise it wraps onto the line the cell does not show. The first chip, alone on the
 * line, shrinks inside its box — detail, then label, down to its icon — and is hidden only when
 * not even that fits.
 */
const ONE_LINE_SIGNALS =
  'flex-wrap content-start items-center gap-[5px] h-5 min-w-0 overflow-hidden [&>*]:max-w-full [&>*:nth-child(n+3)]:hidden';

/** The From line: the sender's name, else the bare address — never `addr <addr>`. */
const senderShort = (sender: string | null | undefined): string => {
  const { name, address } = shownSender(sender);
  return name ?? address;
};

const MessageListItemRow = ({
  thread,
  onOpen,
  onReadChanged,
  selected,
  onToggleSelected,
  selectMode = false,
  density = 'comfortable',
  current = false,
  fit,
  highlightTerms,
  pending = false,
}: MessageListItemProps) => {
  // Before any early return — hooks must run in the same order on every render.
  const { off: aiDraftsOff } = useAiDraftsOff();
  const msg = thread.latestMessage;
  // A spam-rule record (`spamlog_NN`, negative id) has no conversation behind it and
  // every bulk action refuses it: no box, no long-press, no `x`.
  const selectableId =
    onToggleSelected && msg && msg.id > 0 && !thread.threadId.startsWith('spamlog_')
      ? msg.id
      : null;
  // Touch long-press selects (never deselects — the box is on screen by then to untick it).
  const longPress = useLongPress(
    selectableId !== null && onToggleSelected
      ? () => {
          if (!selected) onToggleSelected(selectableId);
        }
      : undefined
  );
  const { data: allDepts = [] } = useDepartments();
  // Teams off: no team chip on the row (one team says nothing).
  const teamsEnabled = useTeamsEnabled();
  const orgCode = useCurrentOrgCode();
  const [copied, setCopied] = useState(false);
  // Optimistic read/unread shadow so the row flips instantly; cleared once the server value
  // catches up on the next fetch.
  const [optimisticRead, setOptimisticRead] = useState<boolean | null>(null);

  if (!msg) return null;

  const primaryDept =
    teamsEnabled && msg.departmentId
      ? allDepts.find((dept) => dept.id === msg.departmentId)
      : undefined;
  const needsRouting = msg.status === 'needs_routing';
  const receivedAt = (msg.metadata as { receivedAt?: string })?.receivedAt ?? msg.createdAt;
  // What the row is sorted by, so the timestamp shown and the ordering agree: when the
  // LAST message in the thread was sent. `lastMessageAt` used to be the conversation's
  // own created/received time (its FIRST message) despite the name — fixed server-side.
  const activityAt = thread.lastMessageAt ?? receivedAt;

  const signalMessage = thread.latestIncomingMessage ?? msg;
  const spine = getSpine(signalMessage, thread);
  const aiState = getAiState(signalMessage, thread, aiDraftsOff);
  const statusBadge = getStatusBadge(msg);
  /** Synthetic spam_log row (`spamlog_NN`, negative id) — see the chip below. */
  const isBlockedSpamLog = thread.threadId.startsWith('spamlog_');
  // Separate axis from the work status: a thread can be awaiting routing AND open.
  const routingBadge = getRoutingBadge(msg);
  const suspicionBadge = getSuspicionBadge(msg);
  const priorityBadge = getPriorityBadge(msg.priority);

  // Shared org-wide read/unread (triage queues only): unread = dot + bold; read =
  // muted. Another agent reading the thread mutes it here too, on the next fetch.
  const isTriage = isTriageMessage(msg);
  const serverIsRead = thread.isRead ?? false;
  const effectiveIsRead =
    optimisticRead !== null && optimisticRead !== serverIsRead ? optimisticRead : serverIsRead;
  const showUnread = isTriage && !effectiveIsRead;
  const senderClass = showUnread
    ? 'font-bold text-foreground'
    : isTriage && effectiveIsRead
      ? 'font-semibold text-muted-foreground'
      : 'font-semibold';

  const handleToggleRead = async (event: ReactMouseEvent) => {
    event.stopPropagation();
    const next = !effectiveIsRead;
    setOptimisticRead(next);
    try {
      if (next) await messageService.markRead(msg.id);
      else await messageService.markUnread(msg.id);
      onReadChanged?.(next, thread);
    } catch (err) {
      setOptimisticRead(!next);
      logger.error('Failed to toggle read state:', err);
    }
  };

  const labels =
    (msg.labels as
      | {
          id: number;
          name: string;
          color: string;
          source?: 'conversation' | 'ticket' | 'contact';
        }[]
      | undefined) ?? [];
  const visibleLabels = labels.slice(0, 2);
  const overflowLabels = labels.slice(2);

  const isFromKBSource = (msg.metadata as { isFromKBSource?: boolean })?.isFromKBSource;
  const linkedTicketKey =
    (msg.metadata as { linkedTicketExternalId?: string })?.linkedTicketExternalId ?? null;
  // One ticket or several (2026-09-30) — the words for each state live in `ticketChip`.
  const chip = ticketChip(thread, linkedTicketKey);
  // Orphan outbound: a sent message that couldn't be paired with an inbound
  // parent during Gmail backfill. Marked status='filtered' + this flag so
  // it stays out of the active inbox; surfacing the badge here so the row
  // is self-explanatory instead of looking like an unanalyzed inbound.
  const isOrphanOutgoing = Boolean((msg.metadata as { orphanOutgoing?: boolean })?.orphanOutgoing);
  // One-sided outbound: same shape as the echo above — our own sent mail with no inbound —
  // but this row is NOT hidden. It kept its status, assignee and SLA and sits in the queue,
  // because hiding these is what let a chargeback negotiation and a delivery claim go unowned
  // for two days. It needs a badge for the opposite reason the echo does: without one it looks
  // like an ordinary thread and nothing says the customer never actually wrote in.
  const isOneSidedOutbound = Boolean(
    (msg.metadata as { oneSidedOutbound?: boolean })?.oneSidedOutbound
  );

  // Don't open the conversation if the click was the end of a text selection
  // — agents need to be able to copy IDs, sender emails, subject text.
  const handleCardClick = (event: React.MouseEvent) => {
    // A press inside a dialog or picker this row renders (portalled) is not a press on the row.
    if (isFromPortal(event)) return;
    const sel = window.getSelection?.();
    if (sel && sel.toString().length > 0) return;
    // Ctrl/⌘-click opens the thread in a new tab (the open-tabs row).
    noteOpenTabClick('threads', event);
    onOpen(thread);
  };

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (isFromPortal(event)) return;
    // Only a key pressed on the ROW opens it. Enter on a button inside it (copy id, Claim) is that
    // button's own press — preventDefault here cancelled it and opened the thread instead.
    if (event.target !== event.currentTarget) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onOpen(thread);
    }
  };

  const compact = density === 'compact';

  // Top-right in the card, vertically centred on the compact line — the same corner as the
  // kanban card so the gesture is the same in every view. stopPropagation: the whole row opens
  // the thread on click, and an agent selecting rows is doing so precisely to avoid opening them.
  const selectBox = selectableId !== null && onToggleSelected && (
    <div
      // Hidden (opacity only — still tabbable and announced) until the row is hovered or
      // focused, or anything is selected; see bulk/selectMode.ts.
      className={cn(
        'absolute right-3 z-20',
        compact ? 'top-1/2 -translate-y-1/2' : 'top-2.5',
        selectBoxRevealClass(selectMode || selected === true)
      )}
      onClick={(event) => event.stopPropagation()}
      // Shift-click would otherwise also drag a text selection across every row between.
      onMouseDown={(event) => {
        if (event.shiftKey) event.preventDefault();
      }}
      // Only the keys the ROW acts on (Enter/Space open it). Everything else bubbles, so the
      // page's `x` / Esc shortcuts still hear a key pressed on a focused box.
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
      }}
      role="presentation"
    >
      <Checkbox
        checked={selected === true}
        // The address is on the THREAD row (what the row shows); latestMessage has no sender.
        aria-label={`Select thread from ${senderLabel(thread.sender || msg.sender)}`}
        onChange={(event) =>
          isRangeClick(event.nativeEvent)
            ? onToggleSelected(selectableId, { range: true })
            : onToggleSelected(selectableId)
        }
      />
    </div>
  );

  // The open (split-pane) row is marked by its own 3px primary edge; a spine painted over it hid
  // that marker on almost every row once spines followed the status (review of #721).
  // …but a warning edge (breached / spam red, at-risk amber) stays even there.
  const spineBar =
    current && spine !== 'red' && spine !== 'amber' ? null : (
      <span
        aria-hidden="true"
        className={`absolute left-0 top-0 bottom-0 w-[3px] ${SPINE_BG[spine]}`}
      />
    );

  const readToggle = isTriage && (
    <Tooltip content={effectiveIsRead ? 'Mark as unread' : 'Mark as read'} size="sm">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={effectiveIsRead ? 'Mark as unread' : 'Mark as read'}
        onClick={handleToggleRead}
        className="shrink-0 p-0.5 w-auto h-auto rounded opacity-0 transition-opacity group-hover:opacity-100 focus:opacity-100 text-muted-foreground hover:text-foreground"
      >
        {effectiveIsRead ? (
          <MailOpen className="w-3.5 h-3.5" />
        ) : (
          <Mail className="w-3.5 h-3.5 text-muted-foreground" />
        )}
      </Button>
    </Tooltip>
  );

  // Unread dot · channel · sender · read toggle. The department leads it in the card and is a
  // coloured square of its own in the compact line, where a chip would eat the sender.
  const identity = (
    <>
      {showUnread && (
        <span aria-hidden="true" className="w-2 h-2 rounded-full bg-primary shrink-0" />
      )}
      <span className="text-muted-foreground shrink-0">{getChannelIcon(msg.channel)}</span>
      <p
        className={cn(
          'flex-1 min-w-0 truncate',
          compact ? 'text-[13.5px]' : 'text-sm',
          senderClass
        )}
      >
        {/* The sender's name alone, in the table and on the card (Messages list v4); no name (or
            a name that IS the address) → the address. The address is in the opened thread. */}
        <Highlight text={senderShort(thread.sender)} terms={highlightTerms} mode="anywhere" />
      </p>
      {readToggle}
    </>
  );

  // Each chip is a TEXT_PILL in a FIT_BOX (chipFit.ts): whole, or shortened to a few letters and
  // "…", or hidden — never a stub, never outside its box. The tooltip or title has all of it.
  const chipClass = TEXT_PILL;

  /*
    The signal chips. The compact line keeps the ones that change what you do next — risk,
    blocked, routing, suspicion, priority, AI, outbound — and drops the lifecycle status (the
    lens chips above already say it) and the labels (decoration at that height). Precedence is
    the card's, so the two at most that fit are the same two the card leads with.
  */
  // Copied / not a recipient / a colleague's mail (metadata.envelope, from 2026-10-20).
  const envelope = envelopeBadge(eventEnvelope(signalMessage.metadata));
  const signals = (
    <>
      {envelope && (
        <Tooltip content={envelope.title} size="sm" className={FIT_BOX}>
          <span className={`${chipClass} bg-muted text-muted-foreground`}>{envelope.label}</span>
        </Tooltip>
      )}
      <MessageSignalBadges message={signalMessage} size="sm" mode="card" />
      <SignalMarks message={signalMessage} />

      {/*
        A spam-log row is NOT a conversation. A spam-rule record whose conversation is no
        longer here is listed so it is not invisible — that silence is what let a real
        customer's mail go missing — but it has no events, notes or activity, so opening
        it shows a read-only dialog instead of the detail pane.

        Without this chip the row is indistinguishable from its neighbours and the dialog
        reads as a bug: you click expecting a thread and get a modal. Say so first.
      */}
      {isBlockedSpamLog && (
        <span className={FIT_BOX}>
          <span
            className={`${chipClass} bg-warning-muted text-warning`}
            title={SPAM_LOG_CARD_COPY.chipTitle}
          >
            {SPAM_LOG_CARD_COPY.chip}
          </span>
        </span>
      )}

      {!compact && statusBadge && (
        <span className={FIT_BOX}>
          <span className={`${chipClass} ${statusBadge.className}`}>{statusBadge.label}</span>
        </span>
      )}

      {/* Says why an otherwise ordinary thread is asking for attention. Without it these
          rejoin the board looking like any other thread, with nothing indicating that
          opening one is what assigns its department. */}
      {routingBadge && (
        <span className={FIT_BOX}>
          <span
            className={`${chipClass} ${routingBadge.className}`}
            title="Open this thread to choose its team"
          >
            {routingBadge.label}
          </span>
        </span>
      )}

      {/* ⛔ The thread is SHOWN now instead of hidden, so it must be MARKED. Unbadged
          suspicion renders possible phishing as ordinary mail — worse than hiding it. */}
      {suspicionBadge && (
        <span className={FIT_BOX}>
          <span
            className={`${chipClass} ${suspicionBadge.className}`}
            title="Flagged suspicious — open it to approve or mark as spam"
          >
            {suspicionBadge.label}
          </span>
        </span>
      )}

      {/* The table has a priority column of its own. */}
      {!compact && priorityBadge && (
        <span className={FIT_BOX}>
          <span className={`${chipClass} ${priorityBadge.className}`}>{priorityBadge.label}</span>
        </span>
      )}

      {aiState && (
        <Tooltip content={aiState.tooltip} size="sm" className={FIT_BOX}>
          <span className={`${chipClass} bg-ai-muted text-ai`}>{aiState.label}</span>
        </Tooltip>
      )}

      {!compact &&
        visibleLabels.map((label) => (
          <Tooltip
            key={label.id}
            content={
              label.source === 'contact'
                ? `${label.name} — inherited from contact`
                : label.source === 'ticket'
                  ? `${label.name} — via linked ticket`
                  : label.name
            }
            size="sm"
          >
            <span className="inline-flex items-center gap-1 h-5 px-[7px] rounded-full text-[11px] font-medium bg-muted text-muted-foreground shrink-0 max-w-full whitespace-nowrap">
              <span
                className="w-[7px] h-[7px] rounded-full shrink-0"
                style={{ backgroundColor: safeCssColor(label.color) }}
              />
              <span className="truncate">{label.name}</span>
            </span>
          </Tooltip>
        ))}
      {!compact && overflowLabels.length > 0 && (
        <Tooltip
          content={
            <ul className="space-y-0.5 text-left">
              {overflowLabels.map((label) => (
                <li key={label.id}>{label.name}</li>
              ))}
            </ul>
          }
          size="sm"
        >
          <span className="inline-flex items-center h-5 px-[7px] rounded-full text-[11px] font-semibold bg-muted text-muted-foreground shrink-0 whitespace-nowrap">
            +{overflowLabels.length}
          </span>
        </Tooltip>
      )}

      {isOneSidedOutbound && !isOrphanOutgoing && (
        <Tooltip
          className={FIT_BOX}
          content="No customer message in this thread — we sent, nobody replied, and no one has picked it up in the app. It may be deliberate outreach; it is here so it does not go unnoticed."
          size="sm"
        >
          <span className={`${chipClass} bg-warning/15 text-warning`}>
            {THREAD_MARK_LABELS.no_reply_yet}
          </span>
        </Tooltip>
      )}

      {isOrphanOutgoing && (
        <Tooltip
          className={FIT_BOX}
          content="Outbound echo — a sent message we couldn't pair with an inbound parent. No analysis runs on it because there's nothing to ask."
          size="sm"
        >
          <span className={`${chipClass} bg-muted text-muted-foreground`}>
            {QUEUE_LABELS.outbound_echo}
          </span>
        </Tooltip>
      )}

      {/* Resolved is shown by the canonical getStatusBadge chip above — no
          separate chip here (it would double-badge the same card). */}
    </>
  );

  // Conversation id — a muted reference beside the ticket, thread and attachment icons
  // rather than a header line of its own.
  const copyRef = (
    <Button
      type="button"
      variant="ghost"
      className="font-mono shrink-0 inline-flex items-center gap-1 p-0 h-auto text-[11px] text-muted-foreground/70 cursor-pointer hover:text-foreground hover:bg-transparent"
      title={copied ? 'Copied!' : 'Copy link to this thread'}
      onClick={(event) => {
        event.stopPropagation();
        void navigator.clipboard
          .writeText(`${window.location.origin}/threads?id=${getConvUrlId(msg, orgCode)}`)
          .then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          });
      }}
    >
      {formatConvId(msg, orgCode)}
      {copied ? (
        <Check className="w-3 h-3 text-success" />
      ) : (
        <Copy className="w-3 h-3 opacity-50" />
      )}
    </Button>
  );

  // Ticket · messages · attachments: beside the subject in the table, in the footer on the card.
  const ticketRef = chip && (
    <Tooltip content={chip.tooltip} size="sm">
      <span className="inline-flex items-center gap-1 text-[11px] font-mono text-muted-foreground/70 shrink-0">
        <Ticket className="w-3 h-3" />
        {chip.label}
      </span>
    </Tooltip>
  );
  const countRef = thread.messageCount > 1 && (
    <Tooltip content={`${thread.messageCount} messages in thread`} size="sm">
      <span className="inline-flex items-center gap-1 text-[11px] font-mono text-muted-foreground/70 shrink-0">
        <MessagesSquare className="w-3 h-3" />
        {thread.messageCount}
      </span>
    </Tooltip>
  );
  const attachCount = msg.attachmentCount ?? signalMessage.attachmentCount ?? 0;
  const attachRef = hasAttachments(signalMessage) && (
    <Tooltip content={`${attachCount} attachment(s)`} size="sm">
      <span className="inline-flex items-center gap-1 text-[11px] font-mono text-muted-foreground/70 shrink-0">
        <Paperclip className="w-3 h-3" />
        {attachCount}
      </span>
    </Tooltip>
  );

  const refs: ReactNode = (
    <>
      {copyRef}
      {isFromKBSource && (
        <Tooltip content={THREAD_MARK_LABELS.from_kb} size="sm">
          <span className="inline-flex items-center text-muted-foreground/70">
            <BookOpen className="w-3 h-3" />
          </span>
        </Tooltip>
      )}
      {ticketRef}
      {countRef}
      {attachRef}
    </>
  );

  // A search that matched only inside a message — or only in an internal note — quotes THAT
  // passage, not the latest message; otherwise the row gives no hint why it is listed.
  const matchField = thread.searchMatch?.field;
  const bodySnippet =
    matchField === 'body' || matchField === 'note' ? (thread.searchMatch?.snippet ?? null) : null;
  const inNote = matchField === 'note' && bodySnippet !== null;
  const preview = bodySnippet ?? previewText(thread.latestIncomingMessage?.content ?? msg.content);
  // A note is matched anywhere, like the subject (backend threadSearch.ts' linked text).
  const previewNode = (
    <>
      {inNote && <span className="font-medium text-foreground/80">Note: </span>}
      <Highlight text={preview} terms={highlightTerms} mode={inNote ? 'anywhere' : undefined} />
    </>
  );

  const rowProps = {
    role: 'button' as const,
    tabIndex: 0,
    onClick: handleCardClick,
    // A middle click opens it in a new tab; a double-click keeps the tab it opened.
    onAuxClick: (event: React.MouseEvent) => {
      if (isFromPortal(event)) return;
      openInNewTabOnMiddleClick('threads', event, () => onOpen(thread));
    },
    onDoubleClick: (event: React.MouseEvent) => {
      if (isFromPortal(event)) return;
      keepOpenTabOnDoubleClick('threads', threadTabKey(thread));
    },
    onKeyDown: handleKeyDown,
    'aria-current': current ? ('true' as const) : undefined,
    'aria-busy': pending ? true : undefined,
    ...longPress,
    ...(selectableId !== null ? { [SELECT_ID_ATTRIBUTE]: selectableId } : {}),
  };

  if (compact) {
    /*
      Messages list v4 table row (v3 `.row.rowt`): P · From · Subject (+ thread id, ticket,
      messages, attachments) · Signals · Status · Assignee · Updated, on the header's grid. Narrow — a split
      pane too narrow for the columns (`fit` two-line), or below md — is the design's two-line
      form: from · updated / subject / priority, status, two signals · thread id, assignee.
    */
    const narrow = fit === 'two-line';
    const two = (cls: string) =>
      fit === undefined
        ? cls
            .split(' ')
            .map((token) => `max-md:${token}`)
            .join(' ')
        : narrow
          ? cls
          : '';
    const wide = (cls: `${'md' | 'xl'}:${string}`) => fitClass(fit, cls);
    const status = deriveWorkflowStatus({
      status: msg.status,
      parkedAt: msg.parkedAt,
      lastReplyFromClient: msg.lastReplyFromClient ?? thread.lastReplyFromClient,
    });
    return (
      <div
        {...rowProps}
        data-thread-row
        className={cn(
          'relative grid items-center gap-x-3.5 py-[7px] pl-4 pr-11 min-h-[42px] border-t border-hair first:border-t-0 cursor-pointer outline-none group transition-colors',
          'hover:bg-raised focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
          narrow
            ? 'grid-cols-[minmax(0,1fr)_auto] gap-y-1 py-2.5'
            : fit === undefined
              ? `max-md:grid-cols-[minmax(0,1fr)_auto] max-md:gap-y-1 max-md:py-2.5 ${threadTableGrid(fit)}`
              : threadTableGrid(fit),
          (selected === true || current) && 'bg-primary-muted hover:bg-primary-muted',
          current && 'shadow-[inset_3px_0_0_hsl(var(--primary))]',
          pending && 'opacity-80',
          SELECT_GROUP_CLASS,
          selectableId !== null && TOUCH_PRESS_GUARD_CLASS
        )}
      >
        {spineBar}
        {selectBox}
        <div className={cn(wide('md:grid'), 'place-items-center')}>
          {msg.priority && <PriorityIcon priority={msg.priority} />}
        </div>
        <div className="flex items-center gap-[7px] min-w-0">
          {/* The team as a square in its own colour; a dashed amber outline while it still
              needs routing. The words are in the tooltip. */}
          {needsRouting ? (
            <Tooltip content="Needs routing — open it to choose a team" size="sm">
              <span className="w-2 h-2 rounded-[2px] border-[1.5px] border-dashed border-warning shrink-0" />
            </Tooltip>
          ) : primaryDept ? (
            <Tooltip content={primaryDept.name} size="sm">
              <span
                className="w-2 h-2 rounded-[2px] shrink-0"
                style={{ backgroundColor: safeCssColor(primaryDept.color ?? '') }}
              />
            </Tooltip>
          ) : (
            <span className="w-2 h-2 shrink-0" aria-hidden="true" />
          )}
          {identity}
        </div>
        <div
          className={cn(
            'flex items-baseline gap-2 min-w-0 overflow-hidden whitespace-nowrap text-[13px]',
            two('col-span-2 row-start-2')
          )}
        >
          {msg.subject && (
            <span className="max-w-[55%] font-medium truncate shrink-0">
              <Highlight text={msg.subject} terms={highlightTerms} mode="anywhere" />
            </span>
          )}
          <span className="text-muted-foreground truncate flex-1 min-w-0">{previewNode}</span>
          {!narrow && (
            <span
              className={cn(
                fitClass(fit, 'md:flex'),
                'gap-2 items-center self-center ml-auto shrink-0'
              )}
            >
              {copyRef}
              {ticketRef}
              {countRef}
              {attachRef}
            </span>
          )}
        </div>
        <div className={cn(wide('xl:flex'), ONE_LINE_SIGNALS)}>{signals}</div>
        <div className={wide('md:block')}>
          <ThreadStatusCell status={status} />
        </div>
        <div className={cn(wide('md:flex'), 'justify-end items-center gap-1.5')}>
          <RowPresence conversationId={msg.id} />
          <RowAssignee thread={thread} />
        </div>
        <span
          className={cn(
            'font-mono text-right whitespace-nowrap text-[11px] text-muted-foreground',
            two('col-start-2 row-start-1')
          )}
          title={formatDate(activityAt)}
        >
          {formatAge(activityAt)}
        </span>
        <div
          className={cn(
            'items-center gap-2 min-w-0',
            narrow
              ? 'flex col-span-2 row-start-3'
              : fit === undefined
                ? 'hidden max-md:flex max-md:col-span-2 max-md:row-start-3'
                : 'hidden'
          )}
        >
          {msg.priority && <PriorityIcon priority={msg.priority} />}
          <ThreadStatusCell status={status} />
          <span className={cn('flex', ONE_LINE_SIGNALS)}>{signals}</span>
          <span className="flex-1" />
          {copyRef}
          <RowPresence conversationId={msg.id} />
          <RowAssignee thread={thread} />
        </div>
      </div>
    );
  }

  return (
    <Card
      {...rowProps}
      className={cn(
        'relative p-0 overflow-hidden transition-shadow hover:shadow-md cursor-pointer group',
        (selected === true || current) && 'bg-primary-muted border-primary-line',
        pending && 'opacity-80',
        SELECT_GROUP_CLASS,
        selectableId !== null && TOUCH_PRESS_GUARD_CLASS
      )}
    >
      {spineBar}
      {selectBox}
      {/* pr-11 when a checkbox is drawn: the row's top-right already holds the timestamp, and
          an absolutely-placed box would sit on top of it. */}
      <CardContent className={cn('py-2.5 pl-4 pr-4 space-y-1', onToggleSelected && 'pr-11')}>
        {/* Identity line — dept + channel + sender + read toggle + age on ONE row.
            The conversation id moved down to the reference footer: it is looked
            up, not scanned, and a header row of its own cost every row a full
            line of height with the board showing barely three cards. */}
        <div className="flex items-center gap-[7px] min-w-0">
          {/* HEADER_LEAD (headerFit.ts): the sender comes first, the team chip takes what is
              left down to its icon, then hides; the date before the age drops before either. */}
          <div className={HEADER_LEAD}>
            {(primaryDept ?? needsRouting) && (
              <div
                className={cn(
                  HEADER_CHIP,
                  HEADER_TEAM,
                  needsRouting ? 'min-w-[24px]' : 'min-w-[36px]'
                )}
              >
                {needsRouting ? (
                  <DepartmentBadge variant="needs" />
                ) : (
                  primaryDept && <DepartmentBadge variant="primary" dept={primaryDept} />
                )}
              </div>
            )}
            <span className={cn(HEADER_SENDER, 'gap-[7px]')}>{identity}</span>
          </div>
          <HeaderWhen at={activityAt} withDate />
        </div>

        {/* Which of our addresses this arrived at. A mailbox answers to several
            aliases, so the source's name doesn't answer it. Renders nothing at
            all for mail ingested before the BE recorded it. */}
        <ReceivedAtAddresses recipients={msg.recipients} />

        {/* Subject (muted) */}
        {msg.subject && (
          <p className="text-[12.5px] text-muted-foreground truncate">
            <Highlight text={msg.subject} terms={highlightTerms} mode="anywhere" />
          </p>
        )}

        {/* Preview — 1 line of the latest incoming message content */}
        <p
          className={cn(
            'text-[13.5px] text-muted-foreground',
            bodySnippet ? 'line-clamp-2' : 'line-clamp-1'
          )}
        >
          {previewNode}
        </p>

        {/* Sig row — signals, then the reference footer, then the assignee.
            Separator above marks the boundary between content (title/subject/preview)
            and the metadata block (chips + reference footer). */}
        {/* [&>*]:max-w-full: no chip (or the tooltip wrapping it) is ever wider than the card. */}
        <div className="flex flex-wrap gap-[5px] items-center mt-[3px] pt-[7px] border-t border-hair [&>*]:max-w-full">
          {signals}
          {refs}
          <span className="flex-1" />
          <RowPresence conversationId={msg.id} />
          <RowAssignee thread={thread} />
        </div>
      </CardContent>
    </Card>
  );
};

/**
 * Memoised: the page re-renders on every list read, count, toggle and keystroke in its bar, and
 * fifty rows each re-deriving badges, spines and highlights on each of those is what made the
 * list lag. The page passes stable callbacks; a row redraws when ITS props change.
 */
export const MessageListItem = memo(MessageListItemRow);
