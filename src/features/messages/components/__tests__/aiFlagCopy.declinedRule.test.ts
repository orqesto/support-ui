import { describe, expect, it } from 'vitest';
import { RULE_NOT_CONFIRMED, suggestionSublabelOf } from '../aiFlagCopy';

const RULE = { source: 'keyword_rule', keywordRule: { name: 'Returns' } };

describe('suggestionSublabelOf — a keyword rule the meaning check did not confirm', () => {
  it('says the check did not confirm the rule when the draft is suggested only', () => {
    expect(suggestionSublabelOf({ ...RULE, suggestedOnly: true })).toBe(
      `Keyword rule "Returns" · ${RULE_NOT_CONFIRMED}`
    );
    expect(RULE_NOT_CONFIRMED).toBe('not confirmed by the check');
  });

  it('control: without suggestedOnly the label is unchanged', () => {
    expect(suggestionSublabelOf(RULE)).toBe('Keyword rule "Returns"');
    expect(suggestionSublabelOf({ ...RULE, suggestedOnly: false })).toBe('Keyword rule "Returns"');
  });

  it('a draft that is not a keyword rule never gets the words', () => {
    expect(suggestionSublabelOf({ source: 'ai', suggestedOnly: true })).toBeUndefined();
  });
});
