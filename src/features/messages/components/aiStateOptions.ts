import { NAMED_REVIEW_REASONS, NEEDS_REVIEW_REASON_LABELS } from './aiFlagCopy';

/**
 * The AI filter's options, one per chip, named like the chip (owner 2026-12-16): the option an agent
 * picks carries the exact words of the chip it lists, and its value is the one the backend filters
 * on (`aiState`, a CSV: the backend's filterPredicates.ts holds one predicate per value, each the
 * same rule as `getAiState` here). A chip with a suffix ("<reason> · draft ready", "Lead · <stage>")
 * belongs to the option its label starts with. `aiStateChipParity.test.ts` checks both halves
 * against the backend's own fixture table.
 */
export type AiStateValue =
  | 'review'
  | 'review_draft'
  | `review_reason:${string}`
  | 'rule_reply_ready'
  | 'rule_suggestion'
  | 'suggested_reply'
  | 'lead'
  | 'no_reply_needed'
  | 'bot_handled'
  | 'needs_info'
  | 'contradiction'
  | 'keyword_reply';

/** The one value of an older backend's list that is not in the new table: the whole review flag. */
export type LegacyAiStateValue = 'needs_review';

export type AiStateSection = 'Needs review' | 'Reply waiting' | 'Other' | 'Marks';

/** `section` is absent only in an older backend's list (no headings there). */
export type AiStateOption = {
  value: AiStateValue | LegacyAiStateValue;
  label: string;
  section?: AiStateSection;
};

/**
 * What the workspace has, from `GET /api/messages/received-at-options` (`signals`); an option for
 * a signal the workspace never had is not offered. Absent on an older backend.
 */
export type FilterSignals = {
  keywordReply: boolean;
  kbOutcome: boolean;
  mergedThreads: boolean;
  alsoMatched: boolean;
};

const reviewReasonValue = (code: string): AiStateValue => `review_reason:${code}`;

/**
 * Every chip of a thread flagged for review: together exactly the whole review flag, which is what
 * the legacy `needs_review` / `ai_suggested` values meant (an old link or saved view expands to it).
 */
export const REVIEW_FAMILY_VALUES: AiStateValue[] = [
  'review',
  'review_draft',
  ...NAMED_REVIEW_REASONS.map(reviewReasonValue),
];

const NEEDS_REVIEW: AiStateOption[] = [
  { value: 'review', label: 'Needs review', section: 'Needs review' },
  { value: 'review_draft', label: 'AI suggested', section: 'Needs review' },
  ...NAMED_REVIEW_REASONS.map(
    (code): AiStateOption => ({
      value: reviewReasonValue(code),
      label: NEEDS_REVIEW_REASON_LABELS[code],
      section: 'Needs review',
    })
  ),
];

const REPLY_WAITING: AiStateOption[] = [
  { value: 'rule_reply_ready', label: 'Rule reply ready', section: 'Reply waiting' },
  { value: 'rule_suggestion', label: 'Rule suggestion', section: 'Reply waiting' },
  { value: 'suggested_reply', label: 'Suggested reply', section: 'Reply waiting' },
];

const OTHER: AiStateOption[] = [
  { value: 'lead', label: 'Lead', section: 'Other' },
  { value: 'no_reply_needed', label: 'No reply needed', section: 'Other' },
  { value: 'bot_handled', label: 'Auto-handled', section: 'Other' },
  // Flags beside the chip (getRiskSignals), named like them.
  { value: 'needs_info', label: 'Needs info', section: 'Other' },
  { value: 'contradiction', label: 'Contradiction', section: 'Other' },
];

const KEYWORD_REPLY: AiStateOption = {
  value: 'keyword_reply',
  label: 'Keyword auto-reply',
  section: 'Marks',
};

/**
 * An older backend (no `signals`) knows only these single values, so its list stays as it is
 * today; only the bot option takes the chip's name, "Auto-handled" (owner 2026-12-16: one name).
 */
const LEGACY_OPTIONS: AiStateOption[] = [
  { value: 'needs_review', label: 'Needs Review' },
  { value: 'needs_info', label: 'Needs Info' },
  { value: 'bot_handled', label: 'Auto-handled' },
  { value: 'lead', label: 'Lead' },
  { value: 'no_reply_needed', label: 'No Reply Needed' },
  { value: 'contradiction', label: 'Contradiction' },
];

export const aiStateOptions = (
  signals: FilterSignals | null,
  leadsHidden: boolean
): AiStateOption[] => {
  const all = signals
    ? [
        ...NEEDS_REVIEW,
        ...REPLY_WAITING,
        ...OTHER,
        ...(signals.keywordReply ? [KEYWORD_REPLY] : []),
      ]
    : LEGACY_OPTIONS;
  return leadsHidden ? all.filter((option) => option.value !== 'lead') : all;
};
