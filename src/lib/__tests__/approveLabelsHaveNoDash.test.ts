/**
 * Label rules 2026-12-21: no dashes in labels. The threat case says "Not a threat";
 * every other filtered thread says "Approve and open" (was "Approve — Move to Open").
 */
import { describe, expect, it } from 'vitest';
import { getFilteredCategoryMeta } from '../messageHelpers';

describe('the approve button of a quarantined thread', () => {
  it.each(['phishing', 'scam'])('%s: "Not a threat"', (category) => {
    expect(getFilteredCategoryMeta(category).approveLabel).toBe('Not a threat');
  });
});

describe('the approve button of a filtered thread', () => {
  it.each(['transactional', 'out_of_office', undefined, 'something_new'])(
    '%s: "Approve and open"',
    (category) => {
      expect(getFilteredCategoryMeta(category).approveLabel).toBe('Approve and open');
    }
  );
});

describe('no approve label has a dash', () => {
  it.each(['phishing', 'scam', 'transactional', 'out_of_office', undefined])('%s', (category) => {
    expect(getFilteredCategoryMeta(category).approveLabel).not.toMatch(/[—–-]/);
  });
});
