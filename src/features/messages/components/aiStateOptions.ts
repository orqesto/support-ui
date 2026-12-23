import { QUEUE_LABELS } from '@/lib/threadStateLabels';
import { CHIP_LABELS } from './signalLabels';

/**
 * The AI State filter's options (thread signals design §3, §5.4; plan Task 11). A backend that
 * serves the signals stores each thread's next step and facts, and filters on exactly what it
 * serves (`aiState`, a CSV it ORs): the next step — Needs review, Suggestion, Customer waits — and
 * the facts — Auto-handled, Lead, Contradiction, Spam, Suspicious. Each option carries the words of
 * the chip or pill it lists (owner 2026-12-16: one name). Suggestion and Auto-handled take a "Made
 * by" refinement (`madeBy`). The frontend computes no chip, so there is nothing here to keep in step
 * with a card rule.
 *
 * A backend that does not serve them (its `signals` carry no `lead`, or it sends no `signals`)
 * fails closed on the new values: it gets the six single values every older backend knows.
 */
export const SIGNAL_AI_STATES = [
  'review',
  'suggestion',
  'customer_waits',
  'auto_handled',
  'lead',
  'contradiction',
  'spam',
  'suspicious',
] as const;
export type AiStateValue = (typeof SIGNAL_AI_STATES)[number];

/** An older backend's single values (a pre-signals list): every older backend knows these six. */
export const LEGACY_AI_STATES = [
  'needs_review',
  'needs_info',
  'bot_handled',
  'lead',
  'no_reply_needed',
  'contradiction',
] as const;
export type LegacyAiStateValue = (typeof LEGACY_AI_STATES)[number];

export type AiStateSection = 'Next step' | 'Facts';

/** `section` is absent only in an older backend's list (no headings there). */
export type AiStateOption = {
  value: AiStateValue | LegacyAiStateValue;
  label: string;
  section?: AiStateSection;
};

/** Who made the reply a Suggestion or Auto-handled thread names (`madeBy`). */
export const MADE_BY_VALUES = ['ai', 'keyword_rule'] as const;
export type MadeByValue = (typeof MADE_BY_VALUES)[number];
export const MADE_BY_OPTIONS: Array<{ value: MadeByValue; label: string }> = [
  { value: 'ai', label: 'AI' },
  { value: 'keyword_rule', label: 'Keyword rule' },
];
/** The values `madeBy` refines; the backend leaves the others as they are. */
export const MADE_BY_REFINES: readonly AiStateValue[] = ['suggestion', 'auto_handled'];

/** Whether an AI State CSV holds a value `madeBy` refines. */
export const madeByApplies = (aiState: string | undefined): boolean =>
  (aiState ?? '')
    .split(',')
    .some((value) => (MADE_BY_REFINES as readonly string[]).includes(value.trim()));

/**
 * The `madeBy` request param: only beside a value it refines (alone it would narrow nothing the
 * agent can see), never `all`.
 */
export const madeByApiParam = (filters: {
  aiState?: string;
  madeBy?: string;
}): { madeBy?: string } =>
  filters.madeBy &&
  (MADE_BY_VALUES as readonly string[]).includes(filters.madeBy) &&
  madeByApplies(filters.aiState)
    ? { madeBy: filters.madeBy }
    : {};

/**
 * What the workspace has, from `GET /api/messages/received-at-options` (`signals`); an option for
 * a signal the workspace never had is not offered. Absent on an older backend. `lead` is sent only
 * by a backend that serves the thread signals (lead qualification set up there, owner §12).
 */
export type FilterSignals = {
  keywordReply: boolean;
  kbOutcome: boolean;
  mergedThreads: boolean;
  alsoMatched: boolean;
  lead?: boolean;
};

/**
 * Every signal on: what the filter offers while the workspace's answer is not in yet, and when
 * the read failed — the backend's own rule (an option is offered, never hidden by an error).
 */
export const ALL_FILTER_SIGNALS: FilterSignals = {
  keywordReply: true,
  kbOutcome: true,
  mergedThreads: true,
  alsoMatched: true,
  lead: true,
};

/**
 * Whether the backend that answers serves the thread signals (and so knows the new values):
 * its `signals` carry `lead`. `undefined` (not read yet, or the wait ran out) is every signal on.
 */
export const servesThreadSignals = (signals: FilterSignals | null | undefined): boolean =>
  signals === undefined || (signals !== null && typeof signals.lead === 'boolean');

const SIGNAL_OPTIONS: AiStateOption[] = [
  { value: 'review', label: CHIP_LABELS.review, section: 'Next step' },
  { value: 'suggestion', label: CHIP_LABELS.suggestion, section: 'Next step' },
  { value: 'customer_waits', label: CHIP_LABELS.customer_waits, section: 'Next step' },
  { value: 'auto_handled', label: CHIP_LABELS.bot_handled, section: 'Facts' },
  { value: 'lead', label: CHIP_LABELS.lead, section: 'Facts' },
  { value: 'contradiction', label: CHIP_LABELS.contradiction, section: 'Facts' },
  { value: 'spam', label: QUEUE_LABELS.spam, section: 'Facts' },
  { value: 'suspicious', label: QUEUE_LABELS.suspicious, section: 'Facts' },
];

/** An older backend's list, in its own words (it still shows these chips). */
const LEGACY_OPTIONS: AiStateOption[] = [
  { value: 'needs_review', label: CHIP_LABELS.review },
  { value: 'needs_info', label: CHIP_LABELS.needs_info },
  { value: 'bot_handled', label: CHIP_LABELS.bot_handled },
  { value: 'lead', label: CHIP_LABELS.lead },
  { value: 'no_reply_needed', label: 'No reply needed' },
  { value: 'contradiction', label: CHIP_LABELS.contradiction },
];

export const aiStateOptions = (
  signals: FilterSignals | null,
  leadsHidden: boolean
): AiStateOption[] => {
  if (!servesThreadSignals(signals)) {
    return leadsHidden
      ? LEGACY_OPTIONS.filter((option) => option.value !== 'lead')
      : LEGACY_OPTIONS;
  }
  const leadOffered = signals?.lead !== false && !leadsHidden;
  return leadOffered ? SIGNAL_OPTIONS : SIGNAL_OPTIONS.filter((option) => option.value !== 'lead');
};
