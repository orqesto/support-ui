/**
 * A browser-only saved view is cleaned before it is applied, by the backend's rules: a value the
 * backend would refuse as this app sends it is turned off ('all', '' for the dates); 'all', flags,
 * negate and Made by are kept.
 */
import { describe, it, expect } from 'vitest';
import { sendableStoredFilters } from '../sendableStoredFilters';
import { defaultFilters } from '@/features/messages/stores/messagesStore';

const keeps = (stored: Record<string, unknown>) => sendableStoredFilters(stored) === stored;

describe('sendableStoredFilters', () => {
  it.each([
    ['lifecycle', 'bogus'],
    ['queue', 'nope'],
    ['read', 'maybe'],
    ['threadStatus', 'done'],
    ['linkedTicketStatus', 'gone'],
    ['ageRange', 'lt1y'],
    ['priority', 'high,urgent'],
    ['priority', ','],
    ['labelId', '3,abc'],
    ['labelId', '99999999999'],
    ['receivedFrom', 'not-a-date'],
    ['receivedTo', 'all'],
  ])('turns a refused %s (%s) off', (key, value) => {
    const off = key === 'receivedFrom' || key === 'receivedTo' ? '' : 'all';
    const cleaned = sendableStoredFilters({ [key]: value, search: 'invoice' });
    expect(cleaned).toEqual({ [key]: off, search: 'invoice' });
    // Stable: the off value is not refused in turn.
    expect(keeps(cleaned)).toBe(true);
  });

  it('a view applied over the current filters leaves no stale filter on (it MERGES)', () => {
    const current = { lifecycle: 'needs_us', priority: 'high' };
    const merged = { ...current, ...sendableStoredFilters({ lifecycle: 'bogus', priority: ',' }) };
    expect(merged).toEqual({ lifecycle: 'all', priority: 'all' });
  });

  it.each([
    ['lifecycle', 'unreviewed'],
    ['lifecycle', 'closed'],
    ['queue', 'needs_routing'],
    ['threadStatus', 'processed'],
    ['priority', 'high, critical'],
    ['labelId', 3],
    ['labelId', '0,12'],
    ['receivedFrom', '2026-12-01T00:00:00.000Z'],
  ])('CONTROL: keeps a value the backend accepts but no menu may offer (%s %s)', (key, value) => {
    expect(keeps({ [key]: value })).toBe(true);
  });

  it("keeps 'all' (it resets the filter when the view is applied)", () => {
    expect(
      keeps({ ageRange: 'all', linkedTicketStatus: 'all', priority: 'all', labelId: 'all' })
    ).toBe(true);
  });

  it('keeps the store defaults whole', () => {
    expect(keeps({ ...defaultFilters })).toBe(true);
  });

  it('keeps what is rewritten before sending: flags, negate, Made by', () => {
    expect(
      keeps({ hasAttachments: '1', slaBreached: 'yes', negate: 'lifecycle,priority', madeBy: 'x' })
    ).toBe(true);
  });
});

describe('a stored false (review of #1908, NIT-1)', () => {
  it('is turned off: this app sends it (false !== "all") and the backend refuses it', () => {
    expect(
      sendableStoredFilters({ lifecycle: false, queue: false, read: false, threadStatus: false })
    ).toEqual({ lifecycle: 'all', queue: 'all', read: 'all', threadStatus: 'all' });
  });

  it('CONTROL: a valid stored value stays as it is', () => {
    expect(sendableStoredFilters({ lifecycle: 'needs_us', read: 'unread' })).toEqual({
      lifecycle: 'needs_us',
      read: 'unread',
    });
  });
});

describe('AI state, KB outcome and ids are checked too (backend contract: aiState, kbOutcome, idMax)', () => {
  it.each([
    ['aiState', 'bogus'],
    ['aiState', 'review,bogus'],
    ['aiState', 'all,review'],
    ['aiState', Array.from({ length: 41 }, () => 'review').join(',')],
    ['aiState', false],
    ['kbOutcome', 'saved,failed'],
    ['kbOutcome', 'pending'],
    ['assigneeId', 'abc'],
    ['assigneeId', '99999999999'],
    ['departmentId', '12x'],
    ['departmentId', 'me'],
    ['messageSourceId', '-1'],
  ])('turns a refused %s (%s) off', (key, value) => {
    expect(sendableStoredFilters({ [key]: value, search: 'invoice' })).toEqual({
      [key]: 'all',
      search: 'invoice',
    });
  });

  it.each([
    ['aiState', 'review, lead'],
    ['aiState', 'review_reason:low_confidence'],
    ['aiState', 'needs_info'],
    ['aiState', Array.from({ length: 40 }, () => 'review').join(',')],
    ['kbOutcome', ' saved '],
    ['kbOutcome', 'nothing_saved'],
    ['assigneeId', 'me'],
    ['assigneeId', 'unassigned'],
    ['assigneeId', '0'],
    ['assigneeId', 7],
    ['departmentId', 'needs_routing'],
    ['departmentId', '2147483647'],
    ['messageSourceId', 'chat'],
    ['messageSourceId', '12'],
  ])('CONTROL: keeps a value the backend accepts or this app rewrites (%s %s)', (key, value) => {
    expect(keeps({ [key]: value })).toBe(true);
  });
});
