/**
 * The AI state's value list on both surfaces. On a backend that serves the thread signals it is a
 * multi-select of the served values under two sections (Next step, Facts); the phone sheet draws
 * those headings as the desktop menu does, each once. Its help draws as a list.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import { FilterTokenBar } from '../FilterTokenBar';
import { FilterSheet } from '../FilterSheet';
import { buildFilterDefs, EMPTY_DYNAMIC_OPTIONS } from '../filterSchema';
import { ALL_FILTER_SIGNALS, type FilterSignals } from '../../aiStateOptions';
import type { FilterState } from '@/features/messages/stores/messagesStore';

afterEach(cleanup);

const SECTIONS = ['Next step', 'Facts'];

// One entry per option: the help must draw as a list, not run together.
const expectedHelpItems = () => {
  const help = buildFilterDefs({ ...EMPTY_DYNAMIC_OPTIONS, signals: ALL_FILTER_SIGNALS }).find(
    (def) => def.key === 'aiState'
  )?.help;
  return Array.isArray(help) ? help.length : -1;
};

const openSheet = (signals: FilterSignals | null, filters = {} as FilterState) => {
  const onFilterChange = vi.fn();
  render(
    <FilterSheet
      open
      onClose={vi.fn()}
      defs={buildFilterDefs({ ...EMPTY_DYNAMIC_OPTIONS, signals })}
      filters={filters}
      isKanban={false}
      resultCount={3}
      onFilterChange={onFilterChange}
      onFilterPatch={vi.fn()}
      onCommitSearch={vi.fn()}
      onClearAll={vi.fn()}
    />
  );
  fireEvent.click(screen.getByText('AI state'));
  return { onFilterChange };
};

describe('phone sheet — AI state', () => {
  it('draws each section heading once, the next step before the facts', () => {
    openSheet(ALL_FILTER_SIGNALS);
    const headings = (text: string) =>
      screen.getAllByText(text).filter((element) => element.tagName === 'DIV');
    for (const section of SECTIONS) expect(headings(section)).toHaveLength(1);
    const nextStep = headings('Next step')[0];
    const waits = screen.getByText('Customer waits');
    const facts = headings('Facts')[0];
    const spam = screen.getByText('Spam');
    // Document order: Next step, its value, Facts, its value.
    expect(nextStep.compareDocumentPosition(waits) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(waits.compareDocumentPosition(facts) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(facts.compareDocumentPosition(spam) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('draws the help as a list, one item per entry', () => {
    openSheet(ALL_FILTER_SIGNALS);
    const items = within(screen.getByTestId('filter-help-list')).getAllByRole('listitem');
    expect(items).toHaveLength(expectedHelpItems());
    expect(items.length).toBeGreaterThan(5);
  });

  it('picks several: a second value is added to the CSV', () => {
    const { onFilterChange } = openSheet(ALL_FILTER_SIGNALS, {
      aiState: 'review',
    } as FilterState);
    fireEvent.click(screen.getByText('Lead'));
    expect(onFilterChange).toHaveBeenCalledWith('aiState', 'review,lead');
  });

  it('older backend: today’s six, no headings, one value replaces the other', () => {
    const { onFilterChange } = openSheet(null, { aiState: 'needs_review' } as FilterState);
    for (const section of SECTIONS) expect(screen.queryByText(section)).toBeNull();
    fireEvent.click(screen.getByText('Lead'));
    expect(onFilterChange).toHaveBeenCalledWith('aiState', 'lead');
  });
});

describe('phone sheet — Made by under the AI state', () => {
  const SERVED: FilterSignals = { ...ALL_FILTER_SIGNALS, lead: true, keywordReply: true };

  it('offered once Suggestion is picked; a tap writes madeBy', () => {
    const { onFilterChange } = openSheet(SERVED, { aiState: 'suggestion' } as FilterState);
    expect(screen.getByText('Made by')).toBeTruthy();
    fireEvent.click(screen.getByText('Keyword rule'));
    expect(onFilterChange).toHaveBeenCalledWith('madeBy', 'keyword_rule');
  });

  it('a tap on the chosen one clears it (a link’s Made by can be undone here)', () => {
    const { onFilterChange } = openSheet(SERVED, {
      aiState: 'auto_handled',
      madeBy: 'keyword_rule',
    } as FilterState);
    fireEvent.click(screen.getByText('Keyword rule'));
    expect(onFilterChange).toHaveBeenCalledWith('madeBy', 'all');
  });

  it('CONTROL: not beside a value it does not refine', () => {
    openSheet(SERVED, { aiState: 'review' } as FilterState);
    expect(screen.queryByText('Made by')).toBeNull();
    expect(screen.queryByText('Keyword rule')).toBeNull();
  });
});

describe('desktop menu — AI state', () => {
  it('draws the help as a list, one item per entry', () => {
    render(
      <FilterTokenBar
        defs={buildFilterDefs({ ...EMPTY_DYNAMIC_OPTIONS, signals: ALL_FILTER_SIGNALS })}
        filters={{} as FilterState}
        isKanban={false}
        onFilterChange={vi.fn()}
        onFilterPatch={vi.fn()}
        onCommitSearch={vi.fn()}
      />
    );
    fireEvent.mouseDown(screen.getByLabelText(/filter or search/i));
    fireEvent.click(screen.getByText('AI state'));
    const items = within(screen.getByTestId('filter-help-list')).getAllByRole('listitem');
    expect(items).toHaveLength(expectedHelpItems());
  });
});
