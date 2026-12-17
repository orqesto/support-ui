/**
 * A raw `aiState` from a URL or a saved view, read for the backend that answers.
 *
 * New backend (`multi`): a CSV of the chip values. The legacy `needs_review` / `ai_suggested`
 * meant the whole review flag, so they open every review-family value and an old link or view
 * still lists every thread flagged for review (Review Focus 1).
 *
 * Older backend (no `signals`, `multi: false`): it knows one value of today's list, so a CSV
 * keeps only its first value that list knows (Review Focus 4).
 */
import { describe, expect, it } from 'vitest';
import { normalizeAiStateCsv } from '../useMessagesUrlSync';
import { REVIEW_FAMILY_VALUES } from '@/features/messages/components/aiStateOptions';

const REVIEW_FAMILY = REVIEW_FAMILY_VALUES.join(',');

describe('normalizeAiStateCsv — new backend (multi)', () => {
  it('an old needs_review link lists every review-flagged thread', () => {
    expect(normalizeAiStateCsv('needs_review', true)).toBe(REVIEW_FAMILY);
  });

  it('an old ai_suggested link does the same', () => {
    expect(normalizeAiStateCsv('ai_suggested', true)).toBe(REVIEW_FAMILY);
  });

  it('in_human_work never had a control: no filter', () => {
    expect(normalizeAiStateCsv('in_human_work', true)).toBeUndefined();
  });

  it('keeps the values the backend knows and drops the rest', () => {
    expect(normalizeAiStateCsv('review,lead,bogus', true)).toBe('review,lead');
  });

  it('a review reason the backend names is kept; an unknown one is dropped', () => {
    const [reason] = REVIEW_FAMILY_VALUES.filter((value) => value.startsWith('review_reason:'));
    expect(normalizeAiStateCsv(`${reason},review_reason:not_a_reason`, true)).toBe(reason);
  });

  it('a legacy value inside a CSV expands without repeating a value', () => {
    expect(normalizeAiStateCsv('review,needs_review,lead', true)).toBe(`${REVIEW_FAMILY},lead`);
  });

  it('nothing, all, or only junk ⇒ no filter', () => {
    expect(normalizeAiStateCsv(null, true)).toBeUndefined();
    expect(normalizeAiStateCsv(undefined, true)).toBeUndefined();
    expect(normalizeAiStateCsv('all', true)).toBeUndefined();
    expect(normalizeAiStateCsv('bogus', true)).toBeUndefined();
  });
});

describe('normalizeAiStateCsv — older backend (single)', () => {
  it('legacy values stay as they are', () => {
    expect(normalizeAiStateCsv('needs_review', false)).toBe('needs_review');
    expect(normalizeAiStateCsv('bot_handled', false)).toBe('bot_handled');
  });

  it('ai_suggested opens Needs Review, as it does today', () => {
    expect(normalizeAiStateCsv('ai_suggested', false)).toBe('needs_review');
  });

  it('a CSV keeps only its first value the old list knows', () => {
    expect(normalizeAiStateCsv('review,lead', false)).toBe('lead');
    expect(normalizeAiStateCsv('contradiction,lead', false)).toBe('contradiction');
  });

  it('a value only the new list has ⇒ no filter', () => {
    expect(normalizeAiStateCsv('review', false)).toBeUndefined();
    expect(normalizeAiStateCsv('in_human_work', false)).toBeUndefined();
  });
});
