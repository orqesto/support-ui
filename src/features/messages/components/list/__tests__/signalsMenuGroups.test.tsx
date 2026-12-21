/**
 * The Signals column menu groups the review reasons and the KB outcomes under rows that open in
 * place (owner 2026-12-18: the flat list of ~40 rows was taller than the screen). Every filter
 * stays reachable; a group opening changes no filter.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { FilterState } from '@/features/messages/stores/messagesStore';
import { defaultFilters } from '@/features/messages/stores/messagesStore';
import { presetToSorting } from '@/features/messages/components/sortPresets';
import { ALL_FILTER_SIGNALS, type FilterSignals } from '../../aiStateOptions';
import { NAMED_REVIEW_REASONS, NEEDS_REVIEW_REASON_LABELS } from '../../aiFlagCopy';
import type * as FilterSchemaModule from '@/features/messages/components/filters/filterSchema';
import { ThreadTableHeader } from '../ThreadTableHeader';

const state: { signals: FilterSignals | null; fakeReason: boolean } = {
  signals: ALL_FILTER_SIGNALS,
  fakeReason: false,
};

vi.mock('@/features/messages/components/filters/useFilterOptions', () => ({
  useFilterOptions: () => ({
    assignees: [],
    departments: [],
    sources: [],
    labels: [],
    aliases: [],
    signals: state.signals,
    signalsState: 'known',
  }),
}));
vi.mock('@/features/messages/hooks/useLeadsHidden', () => ({ useLeadsHidden: () => false }));
vi.mock('@/features/messages/components/filters/filterSchema', async (importOriginal) => {
  const real = await importOriginal<typeof FilterSchemaModule>();
  return {
    ...real,
    buildFilterDefs: (dynamic: Parameters<typeof real.buildFilterDefs>[0]) =>
      real.buildFilterDefs(dynamic).map((def) =>
        def.key === 'aiState' && state.fakeReason && def.options
          ? {
              ...def,
              options: [
                ...def.options.slice(0, 3),
                {
                  value: 'review_reason:invented',
                  label: 'Invented reason',
                  section: 'Needs review',
                },
                ...def.options.slice(3),
              ],
            }
          : def
      ),
  };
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

/** The menu's rows in order, a group row ending in "›". */
const rows = (menu: HTMLElement) =>
  Array.from(menu.querySelectorAll<HTMLElement>('[role^="menuitem"]')).map((row) =>
    row.hasAttribute('aria-expanded')
      ? `${row.textContent?.replace(/\d+$/, '').trim()} ›`
      : row.textContent?.trim()
  );

const group = (menu: HTMLElement, name: string) =>
  within(menu).getByRole('menuitem', { name: new RegExp(`^${name}`) });

const REASON_LABELS = NAMED_REVIEW_REASONS.map((code) => NEEDS_REVIEW_REASON_LABELS[code]);
/** The chip of a thread flagged for review with a draft stored: a row inside the group. */
const DRAFT_READY = 'Needs review · draft ready';

beforeEach(() => {
  state.signals = ALL_FILTER_SIGNALS;
  state.fakeReason = false;
});
afterEach(cleanup);

describe('Signals column menu — groups', () => {
  it('🔴 collapsed: the short top level; no review reason and no KB outcome shows', () => {
    const { menu } = open();
    expect(rows(menu)).toEqual([
      'SLA: most urgent',
      'SLA: least urgent',
      'Needs review ›',
      'Rule reply ready',
      'Rule suggestion',
      'Suggested reply',
      'Lead',
      'No reply needed',
      'Auto-handled',
      'Needs info',
      'Contradiction',
      'Keyword auto-reply',
      'KB save ›',
      expect.any(String),
      expect.any(String),
      expect.any(String),
      expect.any(String),
      expect.any(String),
    ]);
    for (const label of [DRAFT_READY, ...REASON_LABELS])
      expect(within(menu).queryByRole('menuitemcheckbox', { name: label })).toBeNull();
    expect(within(menu).queryByRole('menuitemcheckbox', { name: 'Any reason' })).toBeNull();
    // The dropped sub-headings: one AI state heading only.
    expect(within(menu).queryByText('Reply waiting')).toBeNull();
    expect(within(menu).queryByText('Other')).toBeNull();
    expect(within(menu).queryByText('Marks')).toBeNull();
    expect(group(menu, 'Needs review').getAttribute('aria-expanded')).toBe('false');
    expect(group(menu, 'KB save').getAttribute('aria-expanded')).toBe('false');
  });

  it('🔴 Needs review opens in place: Any reason, then every chip of the options’ section', () => {
    state.fakeReason = true;
    const { menu, onFilterPatch } = open();
    fireEvent.click(group(menu, 'Needs review'));
    expect(group(menu, 'Needs review').getAttribute('aria-expanded')).toBe('true');
    const inside = within(within(menu).getByRole('group', { name: 'Needs review' }))
      .getAllByRole('menuitemcheckbox')
      .map((row) => row.textContent?.trim());
    expect(inside[0]).toBe('Any reason');
    // The plain chip (no named reason) is a filter too; it stays, said apart from the group.
    expect(inside[1]).toBe('Needs reviewno named reason');
    expect(
      within(menu).getByRole('menuitemcheckbox', {
        name: 'Needs review',
        description: 'no named reason',
      })
    ).toBeTruthy();
    // The draft-ready chip is a review chip like the others: inside, right after the plain one.
    expect(inside[2]).toBe(DRAFT_READY);
    expect(inside).toContain('Invented reason');
    for (const label of REASON_LABELS) expect(inside).toContain(label);
    expect(inside).toHaveLength(3 + REASON_LABELS.length + 1);
    // Opening a group changes no filter and keeps the menu open.
    expect(onFilterPatch).not.toHaveBeenCalled();
    expect(screen.getByRole('menu', { name: 'Signals column' })).toBeTruthy();
  });

  it('🔴 a selected reason: the group starts open with its check', () => {
    const value = `review_reason:${NAMED_REVIEW_REASONS[0]}`;
    const { menu } = open({ aiState: `suggested_reply,${value}` });
    expect(group(menu, 'Needs review').getAttribute('aria-expanded')).toBe('true');
    const row = within(menu).getByRole('menuitemcheckbox', { name: REASON_LABELS[0] });
    expect(row.getAttribute('aria-checked')).toBe('true');
    expect(group(menu, 'KB save').getAttribute('aria-expanded')).toBe('false');
  });

  it('🔴 a selected KB outcome: the KB group starts open with its check', () => {
    const { menu } = open({ kbOutcome: 'nothing_saved' } as Partial<FilterState>);
    expect(group(menu, 'KB save').getAttribute('aria-expanded')).toBe('true');
    const checked = within(within(menu).getByRole('group', { name: 'KB save' }))
      .getAllByRole('menuitemcheckbox')
      .filter((row) => row.getAttribute('aria-checked') === 'true');
    expect(checked).toHaveLength(1);
    expect(group(menu, 'Needs review').getAttribute('aria-expanded')).toBe('false');
  });

  it('🔴 a collapsed group holding a selection shows the count', () => {
    const value = `review_reason:${NAMED_REVIEW_REASONS[1]}`;
    const { menu } = open({ aiState: value });
    fireEvent.click(group(menu, 'Needs review'));
    expect(group(menu, 'Needs review').getAttribute('aria-expanded')).toBe('false');
    expect(within(menu).getByRole('menuitem', { name: 'Needs review, 1 selected' })).toBeTruthy();
    expect(within(menu).getByRole('menuitem', { name: 'KB save' })).toBeTruthy();
  });

  it('🔴 Needs review · draft ready alone: the group starts open with its check; closed, it counts 1', () => {
    const { menu } = open({ aiState: 'review_draft' });
    expect(group(menu, 'Needs review').getAttribute('aria-expanded')).toBe('true');
    const row = within(within(menu).getByRole('group', { name: 'Needs review' })).getByRole(
      'menuitemcheckbox',
      { name: DRAFT_READY }
    );
    expect(row.getAttribute('aria-checked')).toBe('true');
    expect(anyReason(menu).getAttribute('aria-checked')).toBe('mixed');
    fireEvent.click(group(menu, 'Needs review'));
    expect(within(menu).getByRole('menuitem', { name: 'Needs review, 1 selected' })).toBeTruthy();
  });

  it('🔴 a pick inside a group patches as today: a CSV union, the menu stays open', () => {
    const value = `review_reason:${NAMED_REVIEW_REASONS[2]}`;
    const { menu, onFilterPatch } = open({ aiState: 'suggested_reply' });
    fireEvent.click(group(menu, 'Needs review'));
    fireEvent.click(within(menu).getByRole('menuitemcheckbox', { name: REASON_LABELS[2] }));
    expect(onFilterPatch).toHaveBeenCalledWith({ aiState: `suggested_reply,${value}` });
    expect(screen.getByRole('menu', { name: 'Signals column' })).toBeTruthy();
  });

  /** Every row inside the Needs review group: the plain chip, the draft-ready chip, each reason. */
  const GROUP_VALUES = [
    'review',
    'review_draft',
    ...NAMED_REVIEW_REASONS.map((code) => `review_reason:${code}`),
  ];
  const written = (patch: ReturnType<typeof vi.fn>, call = 0) =>
    (patch.mock.calls[call][0] as { aiState: string }).aiState.split(',');
  const anyReason = (menu: HTMLElement) =>
    within(menu).getByRole('menuitemcheckbox', { name: 'Any reason' });

  it('🔴 Any reason = the rows inside the group: adds them all, the draft-ready chip with them', () => {
    const { menu, onFilterPatch } = open({ aiState: 'suggested_reply' });
    fireEvent.click(group(menu, 'Needs review'));
    expect(anyReason(menu).getAttribute('aria-checked')).toBe('false');
    fireEvent.click(anyReason(menu));
    expect([...written(onFilterPatch)].sort()).toEqual(['suggested_reply', ...GROUP_VALUES].sort());
    expect(written(onFilterPatch)).toContain('review_draft');

    cleanup();
    const again = open({ aiState: written(onFilterPatch).join(',') });
    expect(anyReason(again.menu).getAttribute('aria-checked')).toBe('true');
    expect(
      within(again.menu)
        .getByRole('menuitemcheckbox', { name: DRAFT_READY })
        .getAttribute('aria-checked')
    ).toBe('true');
    fireEvent.click(anyReason(again.menu));
    expect(again.onFilterPatch).toHaveBeenCalledWith({ aiState: 'suggested_reply' });
  });

  it('🔴 one reason picked: Any reason is mixed, not ticked, and a click ADDS the missing rows', () => {
    const value = `review_reason:${NAMED_REVIEW_REASONS[3]}`;
    const { menu, onFilterPatch } = open({ aiState: value });
    // Some rows inside on, not all: "mixed" for assistive tech; the tick rule is unchanged.
    expect(anyReason(menu).getAttribute('aria-checked')).toBe('mixed');
    fireEvent.click(anyReason(menu));
    const next = written(onFilterPatch);
    expect([...next].sort()).toEqual([...GROUP_VALUES].sort());
    expect(next.filter((item) => item === value)).toHaveLength(1);
  });

  it('🔴 every row inside on but the draft-ready chip: Any reason is mixed; a click adds only it', () => {
    const others = GROUP_VALUES.filter((value) => value !== 'review_draft');
    const { menu, onFilterPatch } = open({ aiState: ['suggested_reply', ...others].join(',') });
    expect(anyReason(menu).getAttribute('aria-checked')).toBe('mixed');
    fireEvent.click(anyReason(menu));
    expect([...written(onFilterPatch)].sort()).toEqual(['suggested_reply', ...GROUP_VALUES].sort());
  });

  it('🔴 every row inside on, a row outside on too: Any reason ticked; a click takes only the rows inside', () => {
    const { menu, onFilterPatch } = open({
      aiState: ['suggested_reply', ...GROUP_VALUES].join(','),
    });
    expect(anyReason(menu).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(anyReason(menu));
    expect(onFilterPatch).toHaveBeenCalledWith({ aiState: 'suggested_reply' });
  });

  it('🔴 an old link (needs_review): Any reason and the draft-ready chip ticked; a click writes explicit values', () => {
    const { menu, onFilterPatch } = open({ aiState: 'needs_review' });
    expect(group(menu, 'Needs review').getAttribute('aria-expanded')).toBe('true');
    expect(anyReason(menu).getAttribute('aria-checked')).toBe('true');
    expect(
      within(menu).getByRole('menuitemcheckbox', { name: DRAFT_READY }).getAttribute('aria-checked')
    ).toBe('true');
    // A pick elsewhere keeps the same threads in view, now spelled value by value.
    fireEvent.click(within(menu).getByRole('menuitemcheckbox', { name: 'Suggested reply' }));
    expect([...written(onFilterPatch)].sort()).toEqual(['suggested_reply', ...GROUP_VALUES].sort());

    cleanup();
    const again = open({ aiState: 'needs_review' });
    // The whole review flag is exactly the rows inside: Any reason takes all of it away.
    fireEvent.click(anyReason(again.menu));
    expect(again.onFilterPatch).toHaveBeenCalledWith({ aiState: 'all' });
  });

  it('🔴 a KB pick inside its group is single, and the menu stays open where it was', () => {
    const { menu, onFilterPatch } = open();
    fireEvent.click(group(menu, 'KB save'));
    const first = within(within(menu).getByRole('group', { name: 'KB save' })).getAllByRole(
      'menuitemcheckbox'
    )[0];
    fireEvent.click(first);
    expect(onFilterPatch).toHaveBeenCalledTimes(1);
    const patch = onFilterPatch.mock.calls[0][0] as Partial<FilterState>;
    expect(Object.keys(patch)).toEqual(['kbOutcome']);
    // Closed, the menu would open again at its top with the group shut: it stays, group open.
    expect(screen.getByRole('menu', { name: 'Signals column' })).toBe(menu);
    expect(within(menu).getByRole('group', { name: 'KB save' })).toBeTruthy();
  });

  it('🔴 an on/off filter keeps the menu open: flags add up, as a multi filter does', () => {
    const { menu, onFilterPatch } = open();
    fireEvent.click(within(menu).getByRole('menuitemcheckbox', { name: 'SLA breached' }));
    expect(onFilterPatch).toHaveBeenCalledWith({ slaBreached: true });
    expect(screen.getByRole('menu', { name: 'Signals column' })).toBe(menu);
  });

  it('[control] a sort still closes the menu', () => {
    const { menu } = open();
    fireEvent.click(within(menu).getByRole('menuitemcheckbox', { name: 'SLA: least urgent' }));
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('[control] a single pick outside a group still closes its menu (Status)', () => {
    render(
      <ThreadTableHeader
        filters={defaultFilters}
        sorting={presetToSorting('newest')}
        onFilterPatch={vi.fn()}
        onSort={vi.fn()}
        fit="signals"
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /^Status: filter/ }));
    const menu = screen.getByRole('menu', { name: 'Status column' });
    fireEvent.click(within(menu).getAllByRole('menuitemcheckbox')[0]);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('🔴 the keyboard: Enter and Space toggle the group row; arrows reach the rows inside', async () => {
    const user = userEvent.setup();
    const { menu, onFilterPatch } = open();
    const head = group(menu, 'Needs review');
    // The menu puts focus on its first row; the arrows walk from there to the group row.
    await waitFor(() => expect(document.activeElement?.textContent).toBe('SLA: most urgent'));
    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(document.activeElement).toBe(head);
    await user.keyboard('{Enter}');
    expect(head.getAttribute('aria-expanded')).toBe('true');
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement?.textContent?.trim()).toBe('Any reason');
    await user.keyboard('{ArrowUp}');
    expect(document.activeElement).toBe(head);
    await user.keyboard(' ');
    expect(head.getAttribute('aria-expanded')).toBe('false');
    expect(onFilterPatch).not.toHaveBeenCalled();
    expect(screen.getByRole('menu', { name: 'Signals column' })).toBeTruthy();
  });

  it('[control] no keyword mark and no KB filter in the workspace: those rows are absent', () => {
    state.signals = { ...ALL_FILTER_SIGNALS, keywordReply: false, kbOutcome: false };
    const { menu } = open();
    const shown = rows(menu);
    expect(shown).not.toContain('Keyword auto-reply');
    expect(shown).not.toContain('KB ›');
    expect(shown).toContain('Needs review ›');
  });

  it('[control] an older backend (no signals): its flat list as today, no group', () => {
    state.signals = null;
    const { menu } = open();
    expect(
      within(menu)
        .queryAllByRole('menuitem')
        .filter((row) => row.hasAttribute('aria-expanded'))
    ).toHaveLength(0);
    expect(within(menu).getByRole('menuitemcheckbox', { name: 'Needs review' })).toBeTruthy();
  });

  it('🔴 a long reason in the group runs to two lines, not cut off; its name is the whole label', () => {
    const longest = [...REASON_LABELS].sort((left, right) => right.length - left.length)[0];
    const { menu } = open();
    fireEvent.click(group(menu, 'Needs review'));
    const row = within(menu).getByRole('menuitemcheckbox', { name: longest });
    const text = within(row).getByText(longest);
    expect(text).toHaveClass('line-clamp-2');
    expect(text).not.toHaveClass('truncate');
  });

  it('🔴 the plain chip: its hint on a line under the label, not beside it', () => {
    const { menu } = open();
    fireEvent.click(group(menu, 'Needs review'));
    const row = within(menu).getByRole('menuitemcheckbox', { description: 'no named reason' });
    const label = within(row).getByText('Needs review');
    const hint = within(row).getByText('no named reason');
    // One column: the label, then the hint under it. Side by side, the 240px panel squeezed the
    // label onto two lines.
    expect(hint.parentElement).toBe(label.parentElement);
    expect(label.parentElement).toHaveClass('flex-col');
    expect(label.nextElementSibling).toBe(hint);
  });

  it('🔴 the KB outcomes run to two lines too, not cut off', () => {
    const { menu } = open();
    fireEvent.click(group(menu, 'KB save'));
    const rows = within(within(menu).getByRole('group', { name: 'KB save' })).getAllByRole(
      'menuitemcheckbox'
    );
    expect(rows).toHaveLength(4);
    for (const row of rows) {
      const text = within(row).getByText(row.textContent?.trim() ?? '');
      expect(text).toHaveClass('line-clamp-2');
      expect(text).not.toHaveClass('truncate');
    }
  });
});
