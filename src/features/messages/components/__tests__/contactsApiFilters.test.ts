/**
 * Contacts sends the same symbolic assignee values the list and the board do.
 *
 * This builder lived as an inline IIFE inside MessagesPage, where no test could reach it —
 * and it carried the board's defect: `'me'` passed through as though it were a user id.
 * `parseInt('me')` is NaN, so the predicate became `assignee_id = NaN`; since BE #754 an
 * unusable id fails closed, which turns the error into an empty contact list.
 *
 * The non-assignee cases are here as CONTROLS: the extraction must not change them, so a
 * regression in the move shows up as a failure rather than as a quietly different query.
 */
import { describe, expect, it } from 'vitest';
import { buildContactsApiFilters } from '../contactsApiFilters';
import { defaultFilters } from '@/features/messages/stores/messagesStore';

describe('the contacts view and the symbolic assignee values', () => {
  it('sends "Mine" as the boolean the API resolves against the caller', () => {
    const api = buildContactsApiFilters({ ...defaultFilters, assigneeId: 'me' });
    expect(api.assignedToMe).toBe('true');
    expect(api.assigneeId).toBeUndefined();
  });

  it('CONTROL: "Unassigned" still goes as 0', () => {
    const api = buildContactsApiFilters({ ...defaultFilters, assigneeId: 'unassigned' });
    expect(api.assigneeId).toBe('0');
    expect(api.assignedToMe).toBeUndefined();
  });

  it('CONTROL: a real user id passes through', () => {
    const api = buildContactsApiFilters({ ...defaultFilters, assigneeId: '7' });
    expect(api.assigneeId).toBe('7');
    expect(api.assignedToMe).toBeUndefined();
  });
});

describe('the extraction changed nothing else', () => {
  it('"All" sends no view, so resolved customers are listed too', () => {
    expect(buildContactsApiFilters({ ...defaultFilters }).view).toBeUndefined();
  });

  it('CONTROL: "Resolved" still narrows to the resolved lens', () => {
    expect(buildContactsApiFilters({ ...defaultFilters, status: 'resolved' }).view).toBe(
      'resolved'
    );
  });

  it('keeps the needs_routing sentinel as a view, not a department', () => {
    const api = buildContactsApiFilters({ ...defaultFilters, departmentId: 'needs_routing' });
    expect(api.view).toBe('needs_routing');
    expect(api.departmentId).toBeUndefined();
  });

  it('still maps a real department, a status, an aiState and a trimmed search', () => {
    const api = buildContactsApiFilters({
      ...defaultFilters,
      departmentId: '7',
      status: 'resolved',
      aiState: 'lead',
      search: '  ada@example.com  ',
    });
    expect(api.departmentId).toBe('7');
    expect(api.view).toBe('resolved');
    expect(api.aiState).toBe('lead');
    expect(api.search).toBe('ada@example.com');
  });

  it('AI State is sent as the list sends it: the value and its negation (review of #979)', () => {
    expect(buildContactsApiFilters({ ...defaultFilters, aiState: 'no_reply_needed' }).aiState).toBe(
      'no_reply_needed'
    );
    const negated = buildContactsApiFilters({
      ...defaultFilters,
      aiState: 'bot_handled',
      negate: 'aiState,departmentId',
    });
    expect(negated.aiState).toBe('bot_handled');
    expect(negated.negate).toBe('aiState');
    expect(negated.botHandled).toBeUndefined();
    // The old flags are never sent (a CSV has no boolean form); several values are one param.
    const several = buildContactsApiFilters({ ...defaultFilters, aiState: 'review,lead' });
    expect(several.aiState).toBe('review,lead');
    expect(several.isLead).toBeUndefined();
    expect(several.needsHumanReview).toBeUndefined();
    // CONTROL: no AI State, no aiState and no negate.
    const plain = buildContactsApiFilters({ ...defaultFilters, negate: 'aiState' });
    expect(plain.aiState).toBeUndefined();
    expect(plain.negate).toBeUndefined();
  });
});
