/**
 * A filter picked in a column menu that matches nothing used to drop the table, its headers and
 * the open menu with them, so the pick could not be undone where it was made. The headers now
 * stay above the empty line, and the open menu with them.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import type { MessageThread } from '@/services/message.service';
import { defaultFilters } from '@/features/messages/stores/messagesStore';
import { presetToSorting } from '@/features/messages/components/sortPresets';
import { ALL_FILTER_SIGNALS } from '../../aiStateOptions';
import { ThreadListView } from '../ThreadListView';

vi.mock('@/features/messages/components/filters/useFilterOptions', () => ({
  useFilterOptions: () => ({
    assignees: [],
    departments: [],
    sources: [],
    labels: [],
    aliases: [],
    signals: ALL_FILTER_SIGNALS,
    signalsState: 'known',
  }),
}));
vi.mock('@/features/messages/hooks/useLeadsHidden', () => ({ useLeadsHidden: () => false }));
// The caption and the rows are not under test: stand-ins that draw a row per thread.
vi.mock('../../MessagesListCaption', () => ({ MessagesListCaption: () => null }));
vi.mock('../../MessageListItem', () => ({
  MessageListItem: ({ thread }: { thread: MessageThread }) => (
    <div data-testid="row">{thread.threadId}</div>
  ),
}));

type Props = ComponentProps<typeof ThreadListView>;

const props = (overrides: Partial<Props>): Props =>
  ({
    listSelectableIds: [],
    listSelectedCount: 0,
    bulkSelection: { isSelected: () => false },
    listScope: null,
    pagination: { total: 0, totalCapped: false },
    loading: false,
    handleScopeJump: vi.fn(),
    arrivalCounts: {},
    clearArrivalKind: vi.fn(),
    filters: defaultFilters,
    groupByStatus: false,
    setGroupByStatus: vi.fn(),
    sorting: presetToSorting('newest'),
    setSorting: vi.fn(),
    density: 'compact',
    setDensity: vi.fn(),
    layout: 'list',
    setLayout: vi.fn(),
    wideEnoughToSplit: true,
    split: false,
    searchReading: null,
    listTimedOut: false,
    searching: false,
    threads: [],
    activeFilterCount: 1,
    compactRows: true,
    handleFilterPatch: vi.fn(),
    openThreadId: null,
    handleOpenThread: vi.fn(),
    toggleListRow: vi.fn(),
    selectMode: false,
    highlightTerms: [],
    pendingThreadId: null,
    handleRowReadChanged: vi.fn(),
    ...overrides,
  }) as unknown as Props;

const thread = { threadId: 't-1', latestMessage: null } as unknown as MessageThread;

afterEach(cleanup);

describe('an empty table keeps its headers', () => {
  it('🔴 a pick that leaves no rows keeps the open column menu', () => {
    const view = render(<ThreadListView {...props({ threads: [thread] })} />);
    expect(screen.getAllByTestId('row')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: /^Signals: filter and sort/ }));
    const menu = screen.getByRole('menu', { name: 'Signals column' });

    // The pick's answer: no rows.
    view.rerender(<ThreadListView {...props({ threads: [] })} />);

    expect(screen.queryAllByTestId('row')).toHaveLength(0);
    expect(screen.getByText('No threads match this view.')).toBeTruthy();
    // The same menu, still open, still in the page.
    expect(screen.getByRole('menu', { name: 'Signals column' })).toBe(menu);
    expect(menu.isConnected).toBe(true);
  });

  it('[control] cards, not a table: no headers, the empty line alone', () => {
    render(<ThreadListView {...props({ compactRows: false })} />);
    expect(screen.getByText('No threads match this view.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Signals: filter and sort/ })).toBeNull();
  });

  it('[control] the split pane at two lines has no headers: the empty line alone', () => {
    // Unmeasured (jsdom has no layout), the split pane fits two lines.
    render(<ThreadListView {...props({ split: true })} />);
    expect(screen.getByText('No threads match this view.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Signals: filter and sort/ })).toBeNull();
  });
});
