import { describe, expect, it } from 'vitest';
import { suggestionSourceClass, suggestionSourceLabel } from '../suggestionSourceLabel';

describe('Suggested Answer Usage — the source names', () => {
  it("a plain keyword rule's inserted reply reads Keyword rule, not the raw code", () => {
    expect(suggestionSourceLabel('keyword_rule')).toBe('Keyword rule');
  });

  it('a written name is shown as written; only a raw code is capitalised by CSS', () => {
    // `capitalize` turned "Keyword rule" into "Keyword Rule".
    expect(suggestionSourceClass('keyword_rule').split(' ')).not.toContain('capitalize');
    expect(suggestionSourceClass('knowledge_base').split(' ')).not.toContain('capitalize');
    expect(suggestionSourceClass('documentation').split(' ')).toContain('capitalize');
    expect(suggestionSourceClass('toString').split(' ')).toContain('capitalize');
  });

  it('CONTROL: the names it already had', () => {
    expect(suggestionSourceLabel('ai-generated')).toBe('AI Generated');
    expect(suggestionSourceLabel('lead_qualification')).toBe('Lead Qualification');
    expect(suggestionSourceLabel('knowledge_base')).toBe('Knowledge Base');
  });

  it('CONTROL: a source this build does not know is shown as sent (an object key is not a name)', () => {
    expect(suggestionSourceLabel('documentation')).toBe('documentation');
    expect(suggestionSourceLabel('toString')).toBe('toString');
  });
});
