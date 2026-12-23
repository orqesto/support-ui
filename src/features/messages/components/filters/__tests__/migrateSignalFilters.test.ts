/**
 * Old AI State values, rewritten to the served signal set (thread signals design §5.5, plan Task 11).
 *
 * `fixtures/beAiStateAliases.json` is the backend's own data, printed by the backend's code
 * (`AI_STATE_ALIASES`, `KEYWORD_RULE_ALIASES`, `AI_STATES`, `MADE_BY` and the saved-view rewrite
 * `rewriteViewFilters` over the inputs listed there), not typed by hand. The frontend rewrites a
 * link, the stored filters and this browser's views with the same rules the backend's deploy pass
 * applies to the server's views, so a view reads the same wherever it was kept.
 */
import { describe, expect, it } from 'vitest';
import beData from './fixtures/beAiStateAliases.json';
import {
  AI_STATE_ALIASES,
  KEYWORD_RULE_ALIASES,
  migrateSignalFilters,
} from '../migrateSignalFilters';
import { SIGNAL_AI_STATES, MADE_BY_VALUES } from '../../aiStateOptions';

type Filters = Record<string, string | number | boolean>;

describe('the alias table is the backend’s', () => {
  it('same keys and the same target for each', () => {
    expect(Object.keys(AI_STATE_ALIASES).sort()).toEqual(Object.keys(beData.aliases).sort());
    expect(AI_STATE_ALIASES).toEqual(beData.aliases);
  });

  it('the same keyword-rule values', () => {
    expect([...KEYWORD_RULE_ALIASES].sort()).toEqual([...beData.keywordRuleAliases].sort());
  });

  it('the same new values and makers', () => {
    expect([...SIGNAL_AI_STATES]).toEqual(beData.aiStates);
    expect([...MADE_BY_VALUES]).toEqual(beData.madeBy);
  });
});

describe('migrateSignalFilters', () => {
  it.each(beData.rewrites.map((pair) => [JSON.stringify(pair.input), pair]))(
    'rewrites %s as the backend’s pass does',
    (_name, pair) => {
      expect(migrateSignalFilters(pair.input as unknown as Filters)).toEqual(pair.output);
    }
  );

  it('a second run changes nothing (idempotent)', () => {
    for (const pair of beData.rewrites) {
      const once = migrateSignalFilters(pair.input as unknown as Filters);
      expect(migrateSignalFilters(once)).toEqual(once);
    }
  });

  it('an old keyword value opens Suggestion made by a keyword rule', () => {
    expect(migrateSignalFilters({ aiState: 'rule_reply_ready' })).toEqual({
      aiState: 'suggestion',
      madeBy: 'keyword_rule',
    });
  });

  it('the stored "off" value (all) is no AI State and stays', () => {
    const stored = { aiState: 'all', madeBy: 'all', lifecycle: 'needs_us' };
    expect(migrateSignalFilters(stored)).toEqual(stored);
  });

  it('a dropped AI State takes its inversion with it (an inert negate would invert the next pick)', () => {
    expect(migrateSignalFilters({ aiState: 'needs_info', negate: 'lifecycle,aiState' })).toEqual({
      negate: 'lifecycle',
    });
    expect(migrateSignalFilters({ aiState: 'needs_info', negate: 'aiState' })).toEqual({});
  });

  it('an inversion on a kept AI State stays', () => {
    expect(migrateSignalFilters({ aiState: 'needs_review', negate: 'aiState' })).toEqual({
      aiState: 'review',
      negate: 'aiState',
    });
  });

  it('returns the SAME object when nothing changes, so a caller can tell', () => {
    const stored = { aiState: 'review,lead' };
    expect(migrateSignalFilters(stored)).toBe(stored);
  });
});
