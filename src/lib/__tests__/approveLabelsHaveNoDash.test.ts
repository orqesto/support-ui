/** Label rules 2026-12-21: no dashes in labels. The threat case says "Not a threat". */
import { describe, expect, it } from 'vitest';
import { getFilteredCategoryMeta } from '../messageHelpers';

describe('the approve button of a quarantined thread', () => {
  it.each(['phishing', 'scam'])('%s: "Not a threat"', (category) => {
    expect(getFilteredCategoryMeta(category).approveLabel).toBe('Not a threat');
  });
});
