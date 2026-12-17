import { describe, expect, it } from 'vitest';
import { FILTER_SIGNALS_WAIT_MS } from '../readFilterSignals';

describe('the signals wait', () => {
  it('is at most 2 s: the first list fetch of a link with an AI State never waits longer', () => {
    // A literal on purpose: the other tests take their bound from the constant itself.
    expect(FILTER_SIGNALS_WAIT_MS).toBeLessThanOrEqual(2000);
    expect(FILTER_SIGNALS_WAIT_MS).toBeGreaterThan(0);
  });
});
