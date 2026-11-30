import { isRecord } from '@/lib/isRecord';
import { readBounded, sourceOf } from './boundedFieldRead';
import type { BoundedField, FieldSource } from './resolvedField';

/**
 * Keyword rules answer by MEANING (`drafts.keywordMeaningMatch`, BE 2026-11-30): a keyword
 * auto-reply rule that has a description also answers an email with none of its keywords. The
 * platform switch, and how many described rules one email's analysis is shown.
 */
export type KeywordMeaningMatchSetting = {
  enabled: { value: boolean; source: FieldSource };
  maxRules: BoundedField;
};
/** PUT /settings/drafts `{ keywordMeaningMatch }`: only what changed, never empty. */
export type KeywordMeaningMatchInput = { enabled?: boolean; maxRules?: number };

/** Both fields as the backend sends them, else undefined (an older backend, a malformed block). */
export const readKeywordMeaningMatch = (raw: unknown): KeywordMeaningMatchSetting | undefined => {
  if (!isRecord(raw)) return undefined;
  const maxRules = readBounded(raw.maxRules);
  if (!isRecord(raw.enabled) || typeof raw.enabled.value !== 'boolean' || !maxRules)
    return undefined;
  return { enabled: { value: raw.enabled.value, source: sourceOf(raw.enabled.source) }, maxRules };
};
