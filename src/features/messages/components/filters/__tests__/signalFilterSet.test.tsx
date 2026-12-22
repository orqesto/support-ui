/**
 * One set of filters (thread signals design §3, §5.4; plan Task 11): the AI State lists exactly the
 * served values — the next step (Needs review, Suggestion, Customer waits) and the facts
 * (Auto-handled, Lead, Contradiction, Spam, Suspicious) — each named like its chip. Suggestion and
 * Auto-handled take a "Made by" refinement (AI / keyword rule) where the workspace has keyword
 * replies. Lead is offered only where lead qualification is set up (served `signals.lead`, owner
 * §12).
 *
 * A backend that does not serve the signals (`signals` without `lead`, or no `signals` at all)
 * gets the six single values every older backend knows, never a new value it would fail closed on.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { buildFilterDefs, EMPTY_DYNAMIC_OPTIONS, type FilterDef } from '../filterSchema';
import { ALL_FILTER_SIGNALS, type FilterSignals } from '../../aiStateOptions';
import { defaultFilters, type FilterState } from '@/features/messages/stores/messagesStore';
import { presetToSorting } from '@/features/messages/components/sortPresets';
import { tokenText } from '../filterTokens';
import { threadApiFilters } from '@/features/messages/hooks/threadApiFilters';
import { buildSharedFilters } from '@/features/messages/components/kanbanSharedFilters';
import { buildContactsApiFilters } from '@/features/messages/components/contactsApiFilters';
import { ThreadTableHeader } from '../../list/ThreadTableHeader';

const SERVED: FilterSignals = { ...ALL_FILTER_SIGNALS, lead: true };
const NO_LEAD: FilterSignals = { ...SERVED, lead: false };
const NO_KEYWORD: FilterSignals = { ...SERVED, keywordReply: false };
/** Today's staging backend: `signals` without `lead`. */
const UNSERVED: FilterSignals = {
  keywordReply: true,
  kbOutcome: true,
  mergedThreads: true,
  alsoMatched: true,
};

const aiDef = (signals: FilterSignals | null, leadsHidden = false): FilterDef => {
  const def = buildFilterDefs({ ...EMPTY_DYNAMIC_OPTIONS, signals, leadsHidden }).find(
    (entry) => entry.key === 'aiState'
  );
  if (!def) throw new Error('no aiState filter');
  return def;
};
const values = (def: FilterDef) => def.options?.map((option) => option.value);
const labels = (def: FilterDef) => def.options?.map((option) => option.label);

describe('the AI State a backend that serves the signals offers', () => {
  it('exactly the design’s values, named like their chips', () => {
    const def = aiDef(SERVED);
    expect(def.multi).toBe(true);
    expect(values(def)).toEqual([
      'review',
      'suggestion',
      'customer_waits',
      'auto_handled',
      'lead',
      'contradiction',
      'spam',
      'suspicious',
    ]);
    expect(labels(def)).toEqual([
      'Needs review',
      'Suggestion',
      'Customer waits',
      'Auto-handled',
      'Lead',
      'Contradiction',
      'Spam',
      'Suspicious',
    ]);
  });

  it('the next step and the facts are their own sections', () => {
    expect(aiDef(SERVED).options?.map((option) => option.section)).toEqual([
      'Next step',
      'Next step',
      'Next step',
      'Facts',
      'Facts',
      'Facts',
      'Facts',
      'Facts',
    ]);
  });

  it('Lead only where lead qualification is set up', () => {
    expect(values(aiDef(NO_LEAD))).not.toContain('lead');
    expect(values(aiDef(SERVED, true))).not.toContain('lead');
  });

  it('a help line for every option offered', () => {
    const def = aiDef(SERVED);
    const help = [def.help ?? ''].flat();
    expect(help).toHaveLength(8);
    for (const label of labels(def) ?? [])
      expect(help.some((line) => line.startsWith(`${label} — `))).toBe(true);
    expect(help.join('\n')).not.toMatch(/undefined/);
  });

  it('"Made by" refines Suggestion and Auto-handled', () => {
    const sub = aiDef(SERVED).sub;
    expect(sub?.key).toBe('madeBy');
    expect(sub?.label).toBe('Made by');
    expect(sub?.options).toEqual([
      { value: 'ai', label: 'AI' },
      { value: 'keyword_rule', label: 'Keyword rule' },
    ]);
    expect(sub?.appliesTo).toEqual(['suggestion', 'auto_handled']);
  });

  it('no "Made by" where the workspace never had a keyword reply', () => {
    expect(aiDef(NO_KEYWORD).sub).toBeUndefined();
  });
});

describe('a backend that does not serve the signals', () => {
  it.each([
    ['signals without lead (an older backend with signals)', UNSERVED],
    ['no signals at all', null],
  ])('%s: the six single values every older backend knows, no Made by', (_name, signals) => {
    const def = aiDef(signals);
    expect(def.multi).toBeFalsy();
    expect(values(def)).toEqual([
      'needs_review',
      'needs_info',
      'bot_handled',
      'lead',
      'no_reply_needed',
      'contradiction',
    ]);
    expect(def.sub).toBeUndefined();
  });
});

describe('the token and the request carry Made by only where it refines', () => {
  const def = aiDef(SERVED);
  const with_ = (patch: Partial<FilterState>): FilterState => ({ ...defaultFilters, ...patch });

  it('token: "Suggestion · Keyword rule"', () => {
    const filters = with_({ aiState: 'suggestion', madeBy: 'keyword_rule' });
    expect(tokenText(def, 'suggestion', filters)).toBe('Suggestion · Keyword rule');
  });

  it('token: a value Made by does not refine says nothing of it', () => {
    const filters = with_({ aiState: 'review', madeBy: 'keyword_rule' });
    expect(tokenText(def, 'review', filters)).toBe('Needs review');
  });

  it('request: list, board and contacts send madeBy with Suggestion or Auto-handled', () => {
    const filters = with_({ aiState: 'review,auto_handled', madeBy: 'ai' });
    expect(threadApiFilters(filters, false).madeBy).toBe('ai');
    expect(buildSharedFilters(filters).madeBy).toBe('ai');
    expect(buildContactsApiFilters(filters).madeBy).toBe('ai');
  });

  it('request: never madeBy on its own, nor beside a value it does not refine', () => {
    for (const aiState of ['all', 'review,lead']) {
      const filters = with_({ aiState, madeBy: 'keyword_rule' });
      expect(threadApiFilters(filters, false).madeBy).toBeUndefined();
      expect(buildSharedFilters(filters).madeBy).toBeUndefined();
      expect(buildContactsApiFilters(filters).madeBy).toBeUndefined();
    }
  });
});

const headerSignals = vi.hoisted(() => ({ keywordReply: true }));
vi.mock('@/features/messages/components/filters/useFilterOptions', () => ({
  useFilterOptions: () => ({
    assignees: [],
    departments: [],
    sources: [],
    labels: [],
    aliases: [],
    signals: {
      keywordReply: headerSignals.keywordReply,
      kbOutcome: false,
      mergedThreads: false,
      alsoMatched: false,
      lead: true,
    },
    signalsState: 'known',
  }),
}));
vi.mock('@/features/messages/hooks/useLeadsHidden', () => ({ useLeadsHidden: () => false }));

describe('the table header’s Signals menu', () => {
  afterEach(() => {
    cleanup();
    headerSignals.keywordReply = true;
  });
  const open = (filters: Partial<FilterState> = {}) => {
    const onFilterPatch = vi.fn();
    render(
      <ThreadTableHeader
        filters={{ ...defaultFilters, ...filters }}
        sorting={presetToSorting('newest')}
        onFilterPatch={onFilterPatch}
        onSort={vi.fn()}
        fit="signals"
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /^Signals: filter and sort/ }));
    return { onFilterPatch, menu: screen.getByRole('menu', { name: 'Signals column' }) };
  };
  const rows = (menu: HTMLElement) =>
    Array.from(menu.querySelectorAll<HTMLElement>('[role^="menuitem"]')).map((row) =>
      row.textContent?.trim()
    );

  it('lists exactly the design’s values under the AI State', () => {
    const { menu } = open();
    const all = rows(menu);
    const start = all.indexOf('Needs review');
    expect(all.slice(start, start + 8)).toEqual([
      'Needs review',
      'Suggestion',
      'Customer waits',
      'Auto-handled',
      'Lead',
      'Contradiction',
      'Spam',
      'Suspicious',
    ]);
    expect(all).not.toContain('Made by');
    expect(all).not.toContain('Keyword rule');
  });

  it('offers Made by once Suggestion is picked; a pick writes madeBy', () => {
    const { menu, onFilterPatch } = open({ aiState: 'suggestion' });
    expect(rows(menu)).toEqual(expect.arrayContaining(['AI', 'Keyword rule']));
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Keyword rule' }));
    expect(onFilterPatch).toHaveBeenCalledWith({ madeBy: 'keyword_rule' });
  });

  it('no keyword replies: an old link’s Made by is still offered, so it can be changed', () => {
    headerSignals.keywordReply = false;
    const { menu } = open({ aiState: 'auto_handled', madeBy: 'keyword_rule' });
    expect(rows(menu)).toEqual(expect.arrayContaining(['AI', 'Keyword rule']));
  });

  it('CONTROL: no keyword replies and no Made by set: not offered', () => {
    headerSignals.keywordReply = false;
    const { menu } = open({ aiState: 'auto_handled' });
    expect(rows(menu)).not.toContain('Keyword rule');
  });

  it('clearing the column clears Made by too', () => {
    const { onFilterPatch } = open({ aiState: 'suggestion', madeBy: 'ai' });
    fireEvent.click(screen.getByRole('menuitem', { name: /Clear/ }));
    expect(onFilterPatch).toHaveBeenCalledWith(
      expect.objectContaining({ aiState: 'all', madeBy: 'all' })
    );
  });
});
