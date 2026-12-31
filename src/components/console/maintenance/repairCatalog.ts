import { settingsPathText } from '@/lib/settingsMap';

/**
 * The one-off repairs Console → Maintenance can run (backend `/api/system/*`, each global-admin
 * only, dry run unless `apply` is exactly `true`, audit-logged on apply). Each runs in ONE
 * workspace, picked on the page and sent as the request's own `X-Organization-Context`.
 *
 * Repairs that need no person run by themselves, once per workspace: the "Old data repairs" job in
 * the list above them on the page. They have no entry here.
 * Repairs with a screen of their own are listed with a pointer instead (`elsewhere`).
 */

export interface RepairEntry {
  id: string;
  label: string;
  does: string;
  /** The route under `/api/system/`. */
  path: string;
  method?: 'post' | 'get';
  /** A read-only report: no Apply. */
  checkOnly?: boolean;
  /** A report read before one repair: shown inside that repair's row, not as a row of its own. */
  reportFor?: string;
  /** Runs in the background: a GET on the same path reads the newest run. */
  hasProgress?: boolean;
  /** A warning shown before Apply. */
  caution?: string;
  /** Long scans stop at a limit; the next run continues from the result's `nextAfterEventId`. */
  pagedByEventId?: boolean;
}

export const REPAIRS: RepairEntry[] = [
  {
    id: 'requeue-lost-messages',
    label: 'Re-queue lost mail',
    does: 'Inbound mail saved without its processing job (a restart between save and queue) gets the job again.',
    path: 'requeue-lost-messages',
  },
  {
    id: 'repair-swept-reopens',
    label: 'Reopen threads a sweep closed after a reopen',
    does: 'Reopens threads the KB sweep resolved after someone had deliberately reopened them.',
    path: 'repair-swept-reopens',
  },
  {
    id: 'repair-zendesk-closed-replies',
    label: 'Reopen threads a Zendesk import closed after a customer reply',
    does: 'Reopens threads a Zendesk import marked solved or closed although the customer had written after the ticket’s last Zendesk message — mail Zendesk never saw. Threads someone resolved in Odly, and threads we answered afterwards, are left alone.',
    path: 'repair-zendesk-closed-replies',
  },
  {
    id: 'repair-kb-history-live-replies',
    label:
      'Move tickets to In progress where the customer answered on an old knowledge-base thread',
    does: 'Threads first imported from a knowledge-base mailbox’s history kept that status after the customer wrote again, so their answer never moved the ticket out of Pending. Ends the knowledge-base status of threads holding a customer message newer than the mailbox’s knowledge-base date, and works out again who wrote last: where the customer did, the ticket moves to In progress. Threads we answered afterwards stay in Pending; history-only threads and what was mined into the knowledge base are left alone.',
    path: 'repair-kb-history-live-replies',
  },
  {
    id: 'repair-chat-customer-turn',
    label: 'Move chat tickets to In progress where the customer wrote after our reply',
    does: 'Telegram and WhatsApp tickets where the customer wrote again after our reply but the ticket still showed Pending: the ticket moves to In progress so the customer’s message gets an answer. Chats where we answered last, resolved or closed tickets, Slack and email threads are left alone. Up to 500 per run; if more remain, run it again.',
    path: 'repair-chat-customer-turn',
  },
  {
    id: 'repair-held-and-merged-threads',
    label:
      'Put threads back to work where the customer wrote, and fix response times after a merge',
    does: 'Threads still on hold, or resolved/closed, although the customer wrote afterwards and nobody answered: the hold is cleared or the thread is reopened, so it waits on us again. A thank-you alone, spam, and mail older than the open window are left alone. Merged threads whose first reply looks older than the thread itself (shown as a negative SLA): the response time is recalculated from the customer’s first message. Escalated chats whose response time was taken from the chat bot’s answer: recalculated to the first reply by a person (none yet if nobody has answered).',
    path: 'repair-held-and-merged-threads',
  },
  {
    id: 'repair-buried-conversations',
    label: 'Reopen threads a sweep closed while a customer waited',
    does: 'Reopens threads the KB before-cutoff sweep resolved while the customer was still waiting.',
    path: 'repair-buried-conversations',
  },
  {
    id: 'repair-reply-state',
    label: 'Fix stored reply state',
    does: 'Corrects a thread whose stored "waiting on us / on customer" state disagrees with its messages, and its SLA.',
    path: 'repair-reply-state',
  },
  {
    id: 'repair-relayed-direction',
    label: 'Fix relayed mail direction',
    does: 'Our own replies filed as inbound, and relayed form mail with the shop as requester, are corrected.',
    path: 'repair-relayed-direction',
    caution:
      'Declare the workspace’s mailbox aliases first, or real customer mail can be read as ours.',
  },
  {
    id: 'backfill-recipients',
    label: 'Fill recipients on old mail',
    does: 'Fills which of our addresses received each message, for mail stored before recipients were kept, then marks mail the team was only copied on or not addressed in — so it stops running an SLA clock and ringing the new-mail bell.',
    path: 'backfill-recipients',
  },
  {
    id: 'repair-orphan-spam-logs',
    label: 'Re-link spam log rows',
    does: 'Links spam-log rows that lost their thread, or restores mail that was withheld.',
    path: 'repair-orphan-spam-logs',
  },
  {
    id: 'mark-automatic-replies',
    label: 'Mark automatic replies',
    does: 'Finds acknowledgements and out-of-office replies our mailbox sent (by their Auto-Submitted / Precedence headers) that still count as our answer, and on Apply stops them counting — threads where nobody else answered move from Pending back to Needs us. Runs in the background, slowly: Check queues a dry run, then read its result with Progress. Finished runs are kept for an hour. Apply needs a finished Check from the last hour.',
    path: 'mark-automatic-replies',
    hasProgress: true,
    caution: 'Apply only after Progress shows the finished Check and its counts look right.',
  },
  {
    id: 'repair-cross-mailbox-copies',
    label: 'Remove doubled customer emails',
    does: 'An email two mailboxes of one team both stored shows twice in a thread: the second copy is removed (its files and links move to the first). Copies in another thread are only listed.',
    path: 'repair-cross-mailbox-copies',
  },
  {
    id: 'repair-unvalidated-kb-documents',
    label: 'Reject unvalidated KB documents',
    does: 'Rejects KB documents filed without validation, and transaction records (deleted by the 90-day purge).',
    path: 'repair-unvalidated-kb-documents',
  },
  {
    id: 'repair-kb-qa-drift',
    label: 'Re-sync drifted KB Q&A',
    does: 'Rewrites Q&A rows whose shown text drifted from the copy AI drafts read (25 per run).',
    path: 'repair-kb-qa-drift',
  },
  {
    id: 'relayed-fusion-report',
    label: 'Threads holding several customers',
    does: 'Counts threads that relayed form mail merged across more than one customer (report only).',
    path: 'relayed-fusion-report',
    method: 'get',
    checkOnly: true,
    reportFor: 'repair-relayed-direction',
  },
  {
    id: 'spoofed-sender-report',
    label: 'Senders with an address hidden in the name',
    does: 'Counts stored senders whose display name or comment holds another address (for example "CEO <ceo@company.example>" <someone@other.example>), which older mail could store. Report only: it changes nothing. Run it until nothing remains; any count above zero needs a repair.',
    path: 'spoofed-sender-report',
    checkOnly: true,
    pagedByEventId: true,
  },
  {
    id: 'split-campaign-threads',
    label: 'Split threads where several customers replied to one email',
    does: 'Finds threads holding replies from several customers to one email you sent to many (a newsletter, a sale) and gives each of those customers a thread of their own. A supplier or colleague who joined the conversation stays. Check first: it changes nothing and lists the threads.',
    path: 'split-campaign-threads',
    pagedByEventId: true,
    caution:
      'Moves each listed customer’s messages, and our replies to them alone, into a new thread. Tickets, labels and the thread number stay on the original.',
  },
  {
    id: 'repair-lost-attachments',
    label: 'Find attachments lost to Gmail quota',
    does: 'Finds attachments Gmail refused to hand over when it was asked too fast, per mailbox. Apply records them so the next mailbox checks fetch them again. Check first: it changes nothing.',
    path: 'repair-lost-attachments',
    pagedByEventId: true,
  },
];

/** Repairs that have a screen of their own — listed so the page names every repair. */
export const REPAIRS_ELSEWHERE: Array<{ label: string; where: string }> = [
  {
    label: 'KB question text clean-up',
    where: `Workspace ${settingsPathText('system', 'cleanup')}`,
  },
  {
    label: 'Repair bounce damage',
    where: `Workspace ${settingsPathText('system', 'cleanup')} (Bounce repair)`,
  },
  {
    label: 'Split a merged thread',
    where: `Workspace ${settingsPathText('system', 'cleanup')} (Bounce repair)`,
  },
  {
    label: 'Re-read a KB mailbox’s history',
    where: `Workspace ${settingsPathText('system', 'cleanup')} (Knowledge base repair)`,
  },
];

/** The flags a repair sets when it stopped at its limit and should be run again. */
export const moreRemains = (result: Record<string, unknown>): boolean => {
  const pagination = result.pagination as Record<string, unknown> | undefined;
  return (
    result.truncated === true ||
    result.moreRemaining === true ||
    (typeof result.remaining === 'number' && result.remaining > 0) ||
    pagination?.truncated === true
  );
};
