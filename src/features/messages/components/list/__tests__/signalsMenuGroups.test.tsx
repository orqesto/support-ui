/**
 * The Signals column menu: the served AI State values flat under their headings (thread signals
 * plan Task 11), the KB outcomes under one row that opens in place (owner 2026-12-18). Every filter
 * stays reachable; a group opening changes no filter.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { FilterState } from '@/features/messages/stores/messagesStore';
import { defaultFilters } from '@/features/messages/stores/messagesStore';
import { presetToSorting } from '@/features/messages/components/sortPresets';
import { ALL_FILTER_SIGNALS, type FilterSignals } from '../../aiStateOptions';
import { ThreadTableHeader } from '../ThreadTableHeader';

const state: { signals: FilterSignals | null } = { signals: ALL_FILTER_SIGNALS };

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

beforeEach(() => {
  state.signals = ALL_FILTER_SIGNALS;
});
afterEach(cleanup);

describe('Signals column menu — groups', () => {
  it('🔴 the served values, flat under their headings; the KB outcomes fold into one row', () => {
    const { menu } = open();
    expect(rows(menu)).toEqual([
      'SLA: most urgent',
      'SLA: least urgent',
      'Needs review',
      'Suggestion',
      'Customer waits',
      'Auto-handled',
      'Lead',
      'Contradiction',
      'Spam',
      'Suspicious',
      'KB save ›',
      expect.any(String),
      expect.any(String),
      expect.any(String),
      expect.any(String),
      expect.any(String),
    ]);
    // The next step and the facts keep their headings; the old sub-headings are gone.
    expect(within(menu).getByText('Next step')).toBeTruthy();
    expect(within(menu).getByText('Facts')).toBeTruthy();
    expect(within(menu).queryByText('Reply waiting')).toBeNull();
    expect(within(menu).queryByRole('menuitemcheckbox', { name: 'Any reason' })).toBeNull();
    expect(group(menu, 'KB save').getAttribute('aria-expanded')).toBe('false');
  });

  it('🔴 options with their own sections: those are the headings, no empty "AI state" above them', () => {
    const { menu } = open();
    // Two headings in one style, one above the other, read as an empty group (owner, 2026-12-23).
    expect(within(menu).queryByText('AI state')).toBeNull();
    expect(within(menu).getByText('Next step')).toBeTruthy();
  });

  it('🔴 a selected KB outcome: the KB group starts open with its check', () => {
    const { menu } = open({ kbOutcome: 'nothing_saved' } as Partial<FilterState>);
    expect(group(menu, 'KB save').getAttribute('aria-expanded')).toBe('true');
    const checked = within(within(menu).getByRole('group', { name: 'KB save' }))
      .getAllByRole('menuitemcheckbox')
      .filter((row) => row.getAttribute('aria-checked') === 'true');
    expect(checked).toHaveLength(1);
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

  it('[control] no KB filter in the workspace: its row is absent', () => {
    state.signals = { ...ALL_FILTER_SIGNALS, keywordReply: false, kbOutcome: false };
    const { menu } = open();
    const shown = rows(menu);
    expect(shown).not.toContain('KB save ›');
    expect(shown).toContain('Needs review');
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
    // No sections in the old list: the filter's own heading stays.
    expect(within(menu).getByText('AI state')).toBeTruthy();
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
