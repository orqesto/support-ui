import { SIGNAL_AI_STATES, type AiStateValue } from '../aiStateOptions';

/**
 * The OLD AI State values (thread signals design §5.5, owner Q2), a copy of the backend's
 * `AI_STATE_ALIASES` (`aiStateAliases.ts`): each maps onto a served value, or onto `null` (the
 * signal is gone: the value is dropped and the rest of the filter stays). Any `review_reason:<x>`
 * is Needs review. `migrateSignalFilters.test.ts` checks this copy against the backend's own data.
 *
 * TODO(next release): remove with the backend's aliases.
 */
export const AI_STATE_ALIASES: Record<string, AiStateValue | null> = {
  review_draft: 'review',
  needs_review: 'review',
  ai_suggested: 'review',
  rule_reply_ready: 'suggestion',
  rule_suggestion: 'suggestion',
  suggested_reply: 'suggestion',
  bot_handled: 'auto_handled',
  keyword_reply: 'auto_handled',
  no_reply_needed: null,
  needs_info: null,
};

/** Old values that named a keyword rule's draft or reply: they also imply `madeBy=keyword_rule`. */
export const KEYWORD_RULE_ALIASES: ReadonlySet<string> = new Set([
  'rule_reply_ready',
  'rule_suggestion',
  'keyword_reply',
]);

const REVIEW_REASON_PREFIX = 'review_reason:';

const isServedValue = (value: string): value is AiStateValue =>
  (SIGNAL_AI_STATES as readonly string[]).includes(value);

/** Any filter record: a view's `filters` (string | number | boolean) or the store's FilterState. */
type Filters = Record<string, unknown>;

/**
 * Filters (a link, the stored filters, a saved view) with their old `aiState` values rewritten by
 * the backend's deploy-pass rules (`rewriteViewFilters`), so a view reads the same wherever it was
 * kept:
 * - no `aiState`, `all` (the store's "off"), only served values, or an UNKNOWN value: unchanged —
 *   the SAME object, so a caller can tell nothing changed;
 * - an old keyword value adds `madeBy=keyword_rule` only where that is exact (every Suggestion /
 *   Auto-handled term it keeps is keyword-only, and no `madeBy` is set yet): widened, never
 *   narrowed;
 * - a list of only removed values drops `aiState`, and its inversion in `negate` with it (an inert
 *   entry would invert the next AI State picked).
 * Idempotent: the output has only served values, which change nothing.
 */
export const migrateSignalFilters = <T extends Filters>(filters: T): T => {
  const raw = filters.aiState;
  if (typeof raw !== 'string') return filters;
  const values = [
    ...new Set(
      raw
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean)
    ),
  ];
  // State → keyword-only (two values naming one state: the wider one wins).
  const terms = new Map<AiStateValue, boolean>();
  let changed = false;
  for (const value of values) {
    let state: AiStateValue | null;
    let keywordOnly = false;
    if (isServedValue(value)) state = value;
    else if (value.startsWith(REVIEW_REASON_PREFIX)) state = 'review';
    else if (Object.hasOwn(AI_STATE_ALIASES, value)) {
      state = AI_STATE_ALIASES[value];
      keywordOnly = KEYWORD_RULE_ALIASES.has(value);
    } else return filters;
    if (!isServedValue(value)) changed = true;
    if (state === null) continue;
    terms.set(state, (terms.get(state) ?? true) && keywordOnly);
  }
  if (!changed) return filters;
  const { aiState: _old, ...rest } = filters;
  const next: Filters = { ...rest };
  if (terms.size > 0) next.aiState = [...terms.keys()].join(',');
  else if (typeof next.negate === 'string') {
    const kept = next.negate
      .split(',')
      .filter((key) => key.trim() !== 'aiState')
      .join(',');
    if (kept) next.negate = kept;
    else delete next.negate;
  }
  const refined = [...terms].filter(
    ([state]) => state === 'suggestion' || state === 'auto_handled'
  );
  const madeBySet = next.madeBy !== undefined && next.madeBy !== 'all';
  if (refined.length > 0 && refined.every(([, kw]) => kw) && !madeBySet) {
    next.madeBy = 'keyword_rule';
  }
  return next as T;
};
