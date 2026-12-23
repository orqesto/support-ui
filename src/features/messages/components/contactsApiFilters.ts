import { assigneeApiParams } from '@/features/messages/hooks/assigneeApiParams';
import { madeByApiParam } from '@/features/messages/components/aiStateOptions';
import { negateApiParam } from '@/features/messages/hooks/negateApiParam';
import type { FilterState } from '@/features/messages/stores/messagesStore';

/**
 * The filters the Contacts view sends.
 *
 * Extracted from `MessagesPage` for the same reason `buildSharedFilters` was extracted from
 * the board: it is the one part of that JSX whose output is a contract with the backend, and
 * as an inline IIFE inside a 1,000-line page it could not be pinned by a test. It was in fact
 * carrying the same defect the board had — `'me'` sent as though it were a user id — and
 * nothing could have caught it.
 *
 * Behaviour is unchanged from the inline version except for that assignee rule.
 */
export function buildContactsApiFilters(filters: FilterState): Record<string, string> {
  const filterObj: Record<string, string> = {};
  const status = filters.status ?? 'all';
  /**
   * "All" sends NO view: the API then lists everyone who has written in, resolved and closed
   * customers included, minus spam and filtered mail. It used to send `work_queue` (live
   * statuses only) — a client's workspace listed under 3% of its senders (2026-10-20).
   * An API without that default falls back to `work_queue` itself, so either deploy order is safe.
   */
  if (status === 'active') filterObj.view = 'active';
  else if (status === 'awaiting_response') filterObj.awaitingCustomerResponse = 'true';
  else if (status === 'client_replied') filterObj.customerResponded = 'true';
  else if (status === 'suspicious') filterObj.view = 'suspicious';
  else if (status === 'not_analysed') filterObj.view = 'not_analysed';
  else if (status === 'resolved') filterObj.view = 'resolved';
  if (filters.threadStatus && filters.threadStatus !== 'all')
    filterObj.processed = filters.threadStatus as string;
  if (filters.messageSourceId && filters.messageSourceId !== 'all')
    filterObj.messageSourceId = filters.messageSourceId;
  if (filters.receivedAt && filters.receivedAt !== 'all') filterObj.receivedAt = filters.receivedAt;
  if (filters.departmentId && filters.departmentId !== 'all') {
    if (filters.departmentId === 'needs_routing') {
      filterObj.view = 'needs_routing';
    } else {
      filterObj.departmentId = filters.departmentId;
    }
  }
  /**
   * ⛔ Through the helper. `'me'` is SYMBOLIC and must never be sent as an id: the API
   * does `parseInt`, so it arrived as NaN and the predicate became `assignee_id = NaN`.
   * Contacts runs the same query builder server-side and passes the caller's `userId`
   * (`messageContactController`), so the boolean resolves here exactly as in the list.
   */
  Object.assign(filterObj, assigneeApiParams(filters.assigneeId));
  // AI State exactly as the list sends it (threadApiFilters): the value, a CSV the backend ORs
  // (the list's rule), and its negation — the per-state flags alone carried no negation, so a
  // negated filter listed the opposite of the list view (review of #979). The old flags are no
  // longer sent: a CSV has no boolean form.
  const aiState = filters.aiState ?? 'all';
  if (aiState !== 'all') {
    filterObj.aiState = aiState;
    const negate = negateApiParam(filters.negate, ['aiState']);
    if (negate) filterObj.negate = negate;
  }
  Object.assign(filterObj, madeByApiParam(filters));
  // The marks and links, as the list sends them (each param once).
  if (filters.kbOutcome && filters.kbOutcome !== 'all') filterObj.kbOutcome = filters.kbOutcome;
  if (filters.hasMergedThreads) filterObj.hasMergedThreads = 'true';
  if (filters.alsoMatchedTeam) filterObj.alsoMatchedTeam = 'true';
  if (filters.linked === 'has_ticket') filterObj.hasTicket = 'true';
  if (filters.linked === 'has_jira') filterObj.hasJiraTicket = 'true';
  if (filters.priority && filters.priority !== 'all') filterObj.priority = filters.priority;
  if (filters.labelId && filters.labelId !== 'all') filterObj.labelId = filters.labelId;
  if (filters.search?.trim()) filterObj.search = filters.search.trim();
  return filterObj;
}

/**
 * Whether these filters list threads of every lifecycle, so a contact's `hasOpen: false` means
 * all their listed threads are resolved or closed. Under a status filter it would only describe
 * that filter's threads (under "Resolved", every contact), so the mark is not shown there.
 */
export function listsEveryLifecycle(apiFilters: Record<string, string>): boolean {
  return (
    !apiFilters.view &&
    !apiFilters.awaitingCustomerResponse &&
    !apiFilters.customerResponded &&
    !apiFilters.processed
  );
}
