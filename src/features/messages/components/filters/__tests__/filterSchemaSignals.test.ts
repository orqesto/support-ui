/**
 * The AI filter and the three signal filters, as the workspace's `signals` shape them.
 *
 * `signals: null` is an older backend (no `signals` on `received-at-options`): today's
 * single-select list of six, today's values, and none of the new filters (Review Focus 4).
 */
import { describe, expect, it } from 'vitest';
import { buildFilterDefs, EMPTY_DYNAMIC_OPTIONS, type FilterDef } from '../filterSchema';
import type { FilterSignals } from '../../aiStateOptions';

const ALL_TRUE: FilterSignals = {
  keywordReply: true,
  kbOutcome: true,
  mergedThreads: true,
  alsoMatched: true,
};
const ALL_FALSE: FilterSignals = {
  keywordReply: false,
  kbOutcome: false,
  mergedThreads: false,
  alsoMatched: false,
};

const defsFor = (signals: FilterSignals | null): FilterDef[] =>
  buildFilterDefs({ ...EMPTY_DYNAMIC_OPTIONS, signals });
const defOf = (defs: FilterDef[], key: string) => defs.find((def) => def.key === key);
const helpText = (def?: FilterDef) => [def?.help ?? ''].flat().join('\n');
const aiLabels = (defs: FilterDef[]) =>
  defOf(defs, 'aiState')?.options?.map((option) => option.label) ?? [];

describe('filter schema — older backend (signals: null)', () => {
  const defs = defsFor(null);
  const ai = defOf(defs, 'aiState');

  it('AI state is single-select with today’s six values', () => {
    expect(ai?.multi).toBeFalsy();
    expect(ai?.options?.map((option) => option.value)).toEqual([
      'needs_review',
      'needs_info',
      'bot_handled',
      'lead',
      'no_reply_needed',
      'contradiction',
    ]);
  });

  it('the bot option carries the chip’s name, and the old name is gone', () => {
    expect(aiLabels(defs)).toContain('Auto-handled');
    expect(aiLabels(defs)).not.toContain('Bot Handled');
    expect(helpText(ai)).not.toContain('Bot Handled');
  });

  it('offers none of the new filters', () => {
    expect(aiLabels(defs)).not.toContain('Keyword auto-reply');
    expect(defOf(defs, 'kbOutcome')).toBeUndefined();
    expect(defOf(defs, 'hasMergedThreads')).toBeUndefined();
    expect(defOf(defs, 'alsoMatchedTeam')).toBeUndefined();
  });
});

describe('filter schema — new backend', () => {
  it('signals all false: multi-select, no keyword option, no KB / merged / also-matched', () => {
    const defs = defsFor(ALL_FALSE);
    expect(defOf(defs, 'aiState')?.multi).toBe(true);
    expect(aiLabels(defs)).not.toContain('Keyword auto-reply');
    expect(defOf(defs, 'kbOutcome')).toBeUndefined();
    expect(defOf(defs, 'hasMergedThreads')).toBeUndefined();
    expect(defOf(defs, 'alsoMatchedTeam')).toBeUndefined();
  });

  it('signals all true: every new filter is offered, named like its mark', () => {
    const defs = defsFor(ALL_TRUE);
    expect(aiLabels(defs)).toContain('Keyword auto-reply');

    const kb = defOf(defs, 'kbOutcome');
    expect(kb).toMatchObject({ label: 'KB save', group: 'Flags', kind: 'select' });
    expect(kb?.options).toEqual([
      { value: 'saved', label: 'Saved' },
      { value: 'saved_cleaned', label: 'Saved · cleaned by Odly' },
      { value: 'nothing_saved', label: 'Nothing saved' },
      { value: 'failed', label: 'Failed' },
    ]);
    expect(defOf(defs, 'hasMergedThreads')).toMatchObject({
      label: 'Has merged threads',
      group: 'Flags',
      kind: 'flag',
    });
    expect(defOf(defs, 'alsoMatchedTeam')).toMatchObject({
      label: 'Also matched a team',
      group: 'Flags',
      kind: 'flag',
    });
  });

  it('each signal gates only its own filter', () => {
    const kbOnly = defsFor({ ...ALL_FALSE, kbOutcome: true });
    expect(defOf(kbOnly, 'kbOutcome')).toBeDefined();
    expect(defOf(kbOnly, 'hasMergedThreads')).toBeUndefined();
    const mergedOnly = defsFor({ ...ALL_FALSE, mergedThreads: true });
    expect(defOf(mergedOnly, 'hasMergedThreads')).toBeDefined();
    expect(defOf(mergedOnly, 'alsoMatchedTeam')).toBeUndefined();
    const alsoOnly = defsFor({ ...ALL_FALSE, alsoMatched: true });
    expect(defOf(alsoOnly, 'alsoMatchedTeam')).toBeDefined();
    expect(defOf(alsoOnly, 'kbOutcome')).toBeUndefined();
  });

  it('options sit under their sections, and every heading appears once', () => {
    const options = defOf(defsFor(ALL_TRUE), 'aiState')?.options ?? [];
    expect(options.every((option) => option.section)).toBe(true);
    // A heading is drawn where the section changes (FilterMenu), so one run per section.
    const runs = options
      .map((option) => option.section)
      .filter((section, index, all) => section !== all[index - 1]);
    expect(runs).toEqual(['Needs review', 'Reply waiting', 'Other', 'Marks']);
    expect(options.find((option) => option.value === 'review_draft')?.section).toBe('Needs review');
    expect(options.find((option) => option.value === 'keyword_reply')?.section).toBe('Marks');
  });

  it('the help has one entry per option offered, the review reasons as one', () => {
    const ai = defOf(defsFor(ALL_TRUE), 'aiState');
    const options = ai?.options ?? [];
    const reasons = options.filter((option) => option.value.startsWith('review_reason:'));
    expect(reasons.length).toBe(18);
    const entries = ai?.help as string[];
    expect(Array.isArray(entries)).toBe(true);
    expect(entries).toHaveLength(options.length - reasons.length + 1);
    for (const option of options.filter((opt) => !reasons.includes(opt))) {
      expect(entries.filter((entry) => entry.startsWith(`${option.label} — `))).toHaveLength(1);
    }
    expect(
      entries.filter((entry) => reasons.every((reason) => entry.includes(reason.label)))
    ).toHaveLength(1);
    expect(helpText(ai)).not.toContain('undefined');
    // An older backend's list too.
    const legacy = defOf(defsFor(null), 'aiState');
    for (const option of legacy?.options ?? []) expect(helpText(legacy)).toContain(option.label);
    expect(helpText(legacy)).not.toContain('undefined');
  });

  it('the keyword auto-reply entry says sent or prepared, and that the mark stays', () => {
    const entries = defOf(defsFor(ALL_TRUE), 'aiState')?.help as string[];
    const entry = entries.find((line) => line.startsWith('Keyword auto-reply — '));
    expect(entry).toBe(
      'Keyword auto-reply — a keyword rule sent or prepared a reply on this thread (the mark stays after a reply or resolve)'
    );
    expect(
      entries.some((line) => line.endsWith('a keyword rule’s reply is ready and not sent yet'))
    ).toBe(true);
    // Control: a neighbouring entry keeps its meaning.
    expect(entries).toContain('Lead — identified as a business lead');
    expect(entries.join('\n')).not.toContain('replied on the thread');
  });
});
