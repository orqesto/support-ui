import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { Message } from '@/types';
import { getRiskSignals } from '../inboxCardHelpers';
import { NAMED_REVIEW_REASONS, NEEDS_REVIEW_REASON_LABELS } from '../aiFlagCopy';
import { aiStateOptions, type AiStateOption, type FilterSignals } from '../aiStateOptions';

/**
 * One name per option: the AI filter options and the backend fixture table (the backend's own
 * tests/integration/aiStateChipFixtures.json, copied byte for byte). The card no longer computes
 * a chip from these rows (thread signals 2026-12-22: it renders the served `nextStep`), so the
 * chip-per-row check is gone; what stays checks the filter options until they move to the
 * served values. Do not edit the JSON here.
 */
type Fixture = {
  name: string;
  needsHumanReview: boolean;
  needsReviewReason: string | null;
  metadata: Record<string, unknown>;
  isLead: boolean;
  status: string;
  lastReplyFromClient: boolean | null;
  botHandled: boolean;
  keywordReplyRuleId: number | null;
  keywordReplyRuleName: string | null;
  expected: string | null;
  expectedWhenDraftsOff: string | null;
  marks: string[];
};

// Beside this file, wherever the suite is run from.
const FIXTURES = resolve(dirname(fileURLToPath(import.meta.url)), 'aiStateChipFixtures.json');
const fixtures = JSON.parse(readFileSync(FIXTURES, 'utf8')) as Fixture[];

const ALL_TRUE_SIGNALS: FilterSignals = {
  keywordReply: true,
  kbOutcome: true,
  mergedThreads: true,
  alsoMatched: true,
};
const ALL_FALSE_SIGNALS: FilterSignals = {
  keywordReply: false,
  kbOutcome: false,
  mergedThreads: false,
  alsoMatched: false,
};

const options = aiStateOptions(ALL_TRUE_SIGNALS, false);
const optionFor = (value: string): AiStateOption | undefined =>
  options.find((option) => option.value === value);
/**
 * The option a chip's WORDS belong to: the option named exactly like the chip, else the one whose
 * label is the LONGEST prefix ("<label> · <suffix>"). Longest, not first: "Needs review · draft
 * ready" is an option of its own and also starts with "Needs review" (another option).
 */
const optionForLabel = (chipLabel: string): AiStateOption | undefined =>
  options.find((option) => option.label === chipLabel) ??
  options
    .filter((option) => chipLabel.startsWith(`${option.label} · `))
    .sort((left, right) => right.label.length - left.label.length)[0];

const messageOf = (row: Fixture): Message =>
  ({
    id: 1,
    needsHumanReview: row.needsHumanReview,
    needsReviewReason: row.needsReviewReason,
    metadata: row.metadata,
    isLead: row.isLead,
    status: row.status,
    lastReplyFromClient: row.lastReplyFromClient,
    botHandled: row.botHandled,
  }) as unknown as Message;

describe('AI-state chips and filter options are one table', () => {
  it('reads the backend fixture table (control: it is not empty)', () => {
    expect(fixtures.length).toBeGreaterThan(50);
  });

  it('reaches every main-chip option from some fixture', () => {
    const reached = new Set(
      fixtures.flatMap((row) => [row.expected, row.expectedWhenDraftsOff]).filter(Boolean)
    );
    // Needs info and Contradiction are flags beside the chip (getRiskSignals, checked below), and
    // Keyword auto-reply is a mark: none of them is a getAiState chip.
    const notChips = ['needs_info', 'contradiction', 'keyword_reply'];
    const mainChipValues = options
      .map((option) => option.value)
      .filter((value) => !notChips.includes(value));
    expect(mainChipValues.filter((value) => !reached.has(value))).toEqual([]);
    // Control: the list is the whole chip family, the named reasons included.
    expect(mainChipValues).toHaveLength(NAMED_REVIEW_REASONS.length + 8);
  });

  it('names the Contradiction option like the flag the card shows', () => {
    for (const value of ['contradiction']) {
      const label = optionFor(value)?.label;
      for (const row of fixtures) {
        const shown = getRiskSignals(messageOf(row)).some((signal) => signal.label === label);
        expect(shown, `${row.name}: ${value}`).toBe(row.marks.includes(value));
      }
    }
  });

  it('names the draft-ready review chip and its option alike, apart from the plain "Needs review"', () => {
    expect(optionFor('review_draft')).toEqual({
      value: 'review_draft',
      label: 'Needs review · draft ready',
      section: 'Needs review',
    });
    expect(optionForLabel('Needs review · draft ready')?.value).toBe('review_draft');
    expect(optionForLabel('Needs review')?.value).toBe('review');
    // Control: a suffixed reason chip still lands on its reason by prefix.
    const reason = NAMED_REVIEW_REASONS[0];
    expect(optionForLabel(`${NEEDS_REVIEW_REASON_LABELS[reason]} · draft ready`)?.value).toBe(
      `review_reason:${reason}`
    );
  });

  it('labels each named reason with its chip words and puts it under "Needs review"', () => {
    for (const code of NAMED_REVIEW_REASONS) {
      expect(optionFor(`review_reason:${code}`)).toEqual({
        value: `review_reason:${code}`,
        label: NEEDS_REVIEW_REASON_LABELS[code],
        section: 'Needs review',
      });
    }
  });

  it('offers Keyword auto-reply only when the workspace has the signal', () => {
    expect(optionFor('keyword_reply')).toEqual({
      value: 'keyword_reply',
      label: 'Keyword auto-reply',
      section: 'Marks',
    });
    const values = aiStateOptions(ALL_FALSE_SIGNALS, false).map((option) => option.value);
    expect(values).not.toContain('keyword_reply');
    expect(values).toContain('review');
  });

  it('drops Lead when leads are hidden', () => {
    expect(aiStateOptions(ALL_TRUE_SIGNALS, true).map((option) => option.value)).not.toContain(
      'lead'
    );
    expect(options.map((option) => option.value)).toContain('lead');
  });

  it('keeps the list of an older backend (no signals) as it is, with no sections', () => {
    expect(aiStateOptions(null, false)).toEqual([
      { value: 'needs_review', label: 'Needs review' },
      { value: 'needs_info', label: 'Needs info' },
      { value: 'bot_handled', label: 'Auto-handled' },
      { value: 'lead', label: 'Lead' },
      { value: 'no_reply_needed', label: 'No reply needed' },
      { value: 'contradiction', label: 'Contradiction' },
    ]);
    expect(aiStateOptions(null, true).map((option) => option.value)).not.toContain('lead');
  });

  it('gives every option a unique value and every section heading once, in order', () => {
    const values = options.map((option) => option.value);
    expect(new Set(values).size).toBe(values.length);
    const sections = options.map((option) => option.section);
    const runs = sections.filter((section, index) => section !== sections[index - 1]);
    expect(runs).toEqual(['Needs review', 'Reply waiting', 'Other', 'Marks']);
  });
});
