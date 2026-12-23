import { FILTER_NAME_LABELS, THREAD_MARK_LABELS } from '@/lib/threadStateLabels';

/**
 * The words of the thread chips and marks, in one place: the next-step chip (`nextStepChip`), the
 * facts beside it (`getRiskSignals`, `SignalMarks`) and the filter option that lists exactly those
 * threads read them from here, so a filter is named like its chip character for character (owner
 * 2026-12-16).
 *
 * A leaf on purpose (it imports only the lower-layer `@/lib/threadStateLabels`, where the
 * thread STATE words live): `inboxCardHelpers` and `aiStateOptions` both use it.
 * `needs_info` is still read by the thread view's badges (thread signals plan Task 12 decides there).
 */
export const CHIP_LABELS = {
  review: 'Needs review',
  suggestion: 'Suggestion',
  customer_waits: 'Customer waits',
  lead: 'Lead',
  bot_handled: 'Auto-handled',
  // Risk flags beside the chip (getRiskSignals).
  needs_info: 'Needs info',
  contradiction: 'Contradiction',
} as const;

/** The KB mark's outcomes: the mark reads "KB: <label>", the "KB save" filter offers "<label>". */
export const KB_OUTCOME_LABELS = {
  saved: 'Saved',
  saved_cleaned: 'Saved · cleaned by Odly',
  nothing_saved: 'Nothing saved',
  failed: 'Failed',
} as const;

export type KbOutcome = keyof typeof KB_OUTCOME_LABELS;

export const KB_FILTER_LABEL = FILTER_NAME_LABELS.kbOutcome;
export const MERGED_THREADS_LABEL = 'Has merged threads';
export const ALSO_MATCHED_TEAM_LABEL = THREAD_MARK_LABELS.also_matched_team;
