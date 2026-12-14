import { describe, expect, it } from 'vitest';
import { notCoveredLead } from '../draftCoverage';

describe('notCoveredLead', () => {
  it('a draft that answers the question says only what the knowledge base lacks', () => {
    expect(notCoveredLead('covered')).toBe('Also not in the knowledge base');
  });

  it('partly, absent or an unknown value keeps "Not covered by the knowledge base"', () => {
    for (const value of ['partly', undefined, null, 'yes', 1]) {
      expect(notCoveredLead(value)).toBe('Not covered by the knowledge base');
    }
  });
});
