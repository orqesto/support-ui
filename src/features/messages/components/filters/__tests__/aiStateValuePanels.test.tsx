/**
 * The AI state's value list on both surfaces. On a newer backend it is a multi-select of about 29
 * options under four sections; the phone sheet draws those headings as the desktop menu does,
 * each once, so the review reasons sit under "Needs review". The list is long enough to be
 * searchable, and its empty search says what it holds — not "No address matches".
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import { FilterTokenBar } from '../FilterTokenBar';
import { FilterSheet } from '../FilterSheet';
import { buildFilterDefs, EMPTY_DYNAMIC_OPTIONS } from '../filterSchema';
import { ALL_FILTER_SIGNALS, type FilterSignals } from '../../aiStateOptions';
import { NEEDS_REVIEW_REASON_LABELS } from '../../aiFlagCopy';
import type { FilterState } from '@/features/messages/stores/messagesStore';

afterEach(cleanup);

const SECTIONS = ['Needs review', 'Reply waiting', 'Other', 'Marks'];

// One entry per option, the review reasons as one: the help must draw as a list, not run together.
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
  it('draws each section heading once, the review reasons under "Needs review"', () => {
    openSheet(ALL_FILTER_SIGNALS);
    // A heading is a DIV; "Needs review" is also an option's label (a span in its row).
    const headings = (text: string) =>
      screen.getAllByText(text).filter((element) => element.tagName === 'DIV');
    for (const section of SECTIONS) expect(headings(section)).toHaveLength(1);
    const heading = headings('Needs review')[0];
    const reason = screen.getByText(NEEDS_REVIEW_REASON_LABELS.flood);
    const replyWaiting = screen.getByText('Reply waiting');
    // Document order: the heading, then the reason, then the next section.
    expect(heading.compareDocumentPosition(reason) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(
      reason.compareDocumentPosition(replyWaiting) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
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
    for (const section of ['Reply waiting', 'Marks'])
      expect(screen.queryByText(section)).toBeNull();
    fireEvent.click(screen.getByText('Lead'));
    expect(onFilterChange).toHaveBeenCalledWith('aiState', 'lead');
  });

  it('an empty search names options, not addresses', () => {
    openSheet(ALL_FILTER_SIGNALS);
    fireEvent.change(screen.getByLabelText('Search AI state'), { target: { value: 'zzzz' } });
    expect(screen.getByText('No option matches “zzzz”.')).toBeTruthy();
    expect(screen.queryByText(/No address matches/)).toBeNull();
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

  it('an empty search names options, not addresses', () => {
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
    fireEvent.change(screen.getByLabelText('Search AI state'), { target: { value: 'zzzz' } });
    expect(screen.getByText('No option matches “zzzz”.')).toBeTruthy();
  });
});
