import { describe, expect, it } from 'vitest';
import { RULE_NOT_CONFIRMED, suggestionSublabelOf } from '../aiFlagCopy';

const RULE = { source: 'keyword_rule', keywordRule: { name: 'Returns' } };

describe('suggestionSublabelOf — a keyword rule the meaning check did not confirm', () => {
  it('says the check did not confirm the rule when the draft is declined', () => {
    expect(suggestionSublabelOf({ ...RULE, suggestedOnly: true, declined: true })).toBe(
      `Keyword rule "Returns" · ${RULE_NOT_CONFIRMED}`
    );
    expect(RULE_NOT_CONFIRMED).toBe('not confirmed by the check');
  });

  it('control: without declined the label is unchanged', () => {
    expect(suggestionSublabelOf(RULE)).toBe('Keyword rule "Returns"');
    expect(suggestionSublabelOf({ ...RULE, declined: false })).toBe('Keyword rule "Returns"');
  });

  it('control: suggestedOnly alone (an order-lookup or refreshed would-send draft) gets no warning', () => {
    expect(suggestionSublabelOf({ ...RULE, suggestedOnly: true })).toBe('Keyword rule "Returns"');
    expect(suggestionSublabelOf({ ...RULE, suggestedOnly: true, wouldSend: true })).not.toContain(
      RULE_NOT_CONFIRMED
    );
  });

  it('a draft that is not a keyword rule never gets the words', () => {
    expect(
      suggestionSublabelOf({ source: 'ai', suggestedOnly: true, declined: true })
    ).toBeUndefined();
  });
});
