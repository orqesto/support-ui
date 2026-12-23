/**
 * A raw `aiState` from a URL, a saved view or the stored filters, read for the backend that answers.
 *
 * A backend that serves the thread signals (`served`): a CSV of the served values. An old value is
 * rewritten by the backend's own rules (migrateSignalFilters): `needs_review` → `review`,
 * `rule_reply_ready` → `suggestion`, a removed value is dropped, the others stay.
 *
 * An older backend (`served: false`): it knows one of six single values, so a CSV keeps only its
 * first value that list knows; Needs review and Auto-handled keep their old names there.
 */
import { describe, expect, it } from 'vitest';
import { normalizeAiStateCsv } from '../useMessagesUrlSync';

describe('normalizeAiStateCsv — a backend that serves the signals', () => {
  it('an old needs_review link lists Needs review', () => {
    expect(normalizeAiStateCsv('needs_review', true)).toBe('review');
  });

  it('an old ai_suggested link does the same', () => {
    expect(normalizeAiStateCsv('ai_suggested', true)).toBe('review');
  });

  it('any review reason is Needs review', () => {
    expect(normalizeAiStateCsv('review_reason:send_failed', true)).toBe('review');
  });

  it('an old keyword value is Suggestion (its Made by is the link reader’s, migrateAiStateLink)', () => {
    expect(normalizeAiStateCsv('rule_reply_ready', true)).toBe('suggestion');
  });

  it('in_human_work never had a control: no filter', () => {
    expect(normalizeAiStateCsv('in_human_work', true)).toBeUndefined();
  });

  it('keeps the values the backend knows and drops the rest', () => {
    expect(normalizeAiStateCsv('review,lead,bogus', true)).toBe('review,lead');
  });

  it('an old value inside a CSV is rewritten without repeating a value', () => {
    expect(normalizeAiStateCsv('review,needs_review,lead', true)).toBe('review,lead');
  });

  it('a removed value is dropped, the others stay; only removed values ⇒ no filter', () => {
    expect(normalizeAiStateCsv('review,needs_info', true)).toBe('review');
    expect(normalizeAiStateCsv('needs_info,no_reply_needed', true)).toBeUndefined();
  });

  it('nothing, all, or only junk ⇒ no filter', () => {
    expect(normalizeAiStateCsv(null, true)).toBeUndefined();
    expect(normalizeAiStateCsv(undefined, true)).toBeUndefined();
    expect(normalizeAiStateCsv('all', true)).toBeUndefined();
    expect(normalizeAiStateCsv('bogus', true)).toBeUndefined();
  });
});

describe('normalizeAiStateCsv — an older backend (single)', () => {
  it('its values stay as they are', () => {
    expect(normalizeAiStateCsv('needs_review', false)).toBe('needs_review');
    expect(normalizeAiStateCsv('bot_handled', false)).toBe('bot_handled');
  });

  it('ai_suggested opens Needs Review, as it does today', () => {
    expect(normalizeAiStateCsv('ai_suggested', false)).toBe('needs_review');
  });

  it('Needs review and Auto-handled keep their old names there', () => {
    expect(normalizeAiStateCsv('review', false)).toBe('needs_review');
    expect(normalizeAiStateCsv('auto_handled', false)).toBe('bot_handled');
  });

  it('a CSV keeps only its first value the old list knows', () => {
    expect(normalizeAiStateCsv('suggestion,lead', false)).toBe('lead');
    expect(normalizeAiStateCsv('contradiction,lead', false)).toBe('contradiction');
  });

  it('a value only the served list has ⇒ no filter', () => {
    expect(normalizeAiStateCsv('suggestion', false)).toBeUndefined();
    expect(normalizeAiStateCsv('customer_waits', false)).toBeUndefined();
    expect(normalizeAiStateCsv('in_human_work', false)).toBeUndefined();
  });
});
