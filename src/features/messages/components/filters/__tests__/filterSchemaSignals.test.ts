/**
 * The AI filter and the three signal filters, as the workspace's `signals` shape them.
 *
 * `signals: null` is an older backend (no `signals` on `received-at-options`): today's
 * single-select list of six, today's values, and none of the new filters (Review Focus 4).
 */
import { describe, expect, it } from 'vitest';
import { buildFilterDefs, EMPTY_DYNAMIC_OPTIONS, type FilterDef } from '../filterSchema';
import type { FilterSignals } from '../../aiStateOptions';

/** A backend that serves the thread signals sends `lead`. */
const ALL_TRUE: FilterSignals = {
  keywordReply: true,
  kbOutcome: true,
  mergedThreads: true,
  alsoMatched: true,
  lead: true,
};
const ALL_FALSE: FilterSignals = {
  keywordReply: false,
  kbOutcome: false,
  mergedThreads: false,
  alsoMatched: false,
  lead: false,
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
    expect(ai?.sub).toBeUndefined();
    expect(defOf(defs, 'kbOutcome')).toBeUndefined();
    expect(defOf(defs, 'hasMergedThreads')).toBeUndefined();
    expect(defOf(defs, 'alsoMatchedTeam')).toBeUndefined();
  });
});

describe('filter schema — an older backend that sends signals without lead', () => {
  it('the same six single values (it fails closed on a served value), signal filters as its signals say', () => {
    const { lead: _lead, ...unserved } = ALL_TRUE;
    const defs = defsFor(unserved);
    const ai = defOf(defs, 'aiState');
    expect(ai?.multi).toBeFalsy();
    expect(ai?.options?.map((option) => option.value)).toEqual([
      'needs_review',
      'needs_info',
      'bot_handled',
      'lead',
      'no_reply_needed',
      'contradiction',
    ]);
    expect(ai?.sub).toBeUndefined();
    expect(defOf(defs, 'kbOutcome')).toBeDefined();
  });
});

describe('filter schema — new backend', () => {
  it('signals all false: multi-select, no Lead, no Made by, no KB / merged / also-matched', () => {
    const defs = defsFor(ALL_FALSE);
    expect(defOf(defs, 'aiState')?.multi).toBe(true);
    expect(aiLabels(defs)).not.toContain('Lead');
    expect(defOf(defs, 'aiState')?.sub).toBeUndefined();
    expect(defOf(defs, 'kbOutcome')).toBeUndefined();
    expect(defOf(defs, 'hasMergedThreads')).toBeUndefined();
    expect(defOf(defs, 'alsoMatchedTeam')).toBeUndefined();
  });

  it('no keyword replies: Made by is offered only while it is set (an old link)', () => {
    const signals = { ...ALL_TRUE, keywordReply: false };
    const offered = buildFilterDefs({ ...EMPTY_DYNAMIC_OPTIONS, signals, madeByActive: true });
    expect(defOf(offered, 'aiState')?.sub?.key).toBe('madeBy');
    const notSet = buildFilterDefs({ ...EMPTY_DYNAMIC_OPTIONS, signals, madeByActive: false });
    expect(defOf(notSet, 'aiState')?.sub).toBeUndefined();
  });

  it('signals all true: every new filter is offered, named like its mark', () => {
    const defs = defsFor(ALL_TRUE);
    expect(defOf(defs, 'aiState')?.sub?.key).toBe('madeBy');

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
    expect(runs).toEqual(['Next step', 'Facts']);
  });

  it('the help has one entry per option offered, on a served backend and an older one', () => {
    for (const signals of [ALL_TRUE, null]) {
      const ai = defOf(defsFor(signals), 'aiState');
      const options = ai?.options ?? [];
      const entries = ai?.help as string[];
      expect(Array.isArray(entries)).toBe(true);
      expect(entries).toHaveLength(options.length);
      for (const option of options) {
        expect(entries.filter((entry) => entry.startsWith(`${option.label} — `))).toHaveLength(1);
      }
      expect(helpText(ai)).not.toContain('undefined');
    }
  });

  it('the Auto-handled entry says the mark stays after a reply or resolve', () => {
    const entries = defOf(defsFor(ALL_TRUE), 'aiState')?.help as string[];
    expect(entries.find((line) => line.startsWith('Auto-handled — '))).toMatch(
      /stays after a reply or resolve/
    );
    // Control: a neighbouring entry keeps its meaning.
    expect(entries.find((line) => line.startsWith('Customer waits — '))).toMatch(
      /nothing is prepared/
    );
  });
});
