import { describe, expect, it } from 'vitest';
import { normaliseReceivedAtSignals } from '@/services/receivedAtOption';

/**
 * The backend fails open: a filter is offered, never hidden by an error. A signals object with a
 * field missing, or one that is not a boolean, keeps that filter on; only a literal `false`
 * hides it.
 */
describe('normaliseReceivedAtSignals with a partial object', () => {
  it('a missing field counts as present, an explicit false stays false', () => {
    expect(normaliseReceivedAtSignals({ kbOutcome: false })).toEqual({
      keywordReply: true,
      kbOutcome: false,
      mergedThreads: true,
      alsoMatched: true,
    });
  });

  it('a field that is not a boolean counts as present', () => {
    expect(
      normaliseReceivedAtSignals({
        keywordReply: 'no',
        kbOutcome: null,
        mergedThreads: 0,
        alsoMatched: false,
      })
    ).toEqual({ keywordReply: true, kbOutcome: true, mergedThreads: true, alsoMatched: false });
  });

  it('an empty object keeps every signal on, a non-object is an older backend', () => {
    expect(normaliseReceivedAtSignals({})).toEqual({
      keywordReply: true,
      kbOutcome: true,
      mergedThreads: true,
      alsoMatched: true,
    });
    expect(normaliseReceivedAtSignals(undefined)).toBeNull();
    expect(normaliseReceivedAtSignals([])).toBeNull();
  });

  it('the served lead flag is kept as sent; absent stays absent (an older backend)', () => {
    expect(normaliseReceivedAtSignals({ lead: false })?.lead).toBe(false);
    expect(normaliseReceivedAtSignals({ lead: true })?.lead).toBe(true);
    expect(normaliseReceivedAtSignals({ lead: 'yes' })).not.toHaveProperty('lead');
    expect(normaliseReceivedAtSignals({})).not.toHaveProperty('lead');
  });
});
