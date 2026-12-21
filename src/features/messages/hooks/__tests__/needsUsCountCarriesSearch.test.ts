import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  defaultFilters,
  needsUsLens,
  useMessagesStore,
  type FilterState,
} from '@/features/messages/stores/messagesStore';

/**
 * The Needs us pill counts the list its click opens (`onNeedsUs` in ThreadsFilterBar): the
 * default filters, Needs us, and the search the agent typed — nothing else. Without the search the
 * pill said the whole Needs us total over a searched list of a few rows.
 */
const getThreads = vi.fn<(...args: unknown[]) => Promise<unknown>>();
const getThreadBoard = vi.fn<(...args: unknown[]) => Promise<unknown>>();
vi.mock('@/services/message.service', () => ({
  messageService: {
    getThreads: (...args: unknown[]) => getThreads(...args),
    getThreadBoard: (...args: unknown[]) => getThreadBoard(...args),
  },
}));
vi.mock('@/hooks/useDepartmentContextKey', () => ({ useDepartmentContextKey: () => 'all' }));

const { useLaneCounts } = await import('../useLaneCounts');
const { threadApiFilters } = await import('../threadApiFilters');

/**
 * What a click on Needs us lands on: `onNeedsUs` is `patchFilters(needsUsLens(search))`, and
 * `setFilters` MERGES the patch into the current filters. Run through the real store, so a key
 * the lens leaves out survives here exactly as it does in the app.
 */
const clickLandsOn = (filters: FilterState): FilterState => {
  useMessagesStore.setState({ filters });
  useMessagesStore.getState().setFilters(needsUsLens(filters.search));
  return useMessagesStore.getState().filters;
};

const countParams = async (filters: FilterState) => {
  renderHook(() =>
    useLaneCounts({
      countsTick: 0,
      messagesPagination: { total: 0 } as Parameters<typeof useLaneCounts>[0]['messagesPagination'],
      threads: [],
      loading: false,
      refreshing: false,
      searching: false,
      filters,
      displayMode: 'threads',
    })
  );
  // Without the board route each count is one list request: `getThreads(params, 1, 1)`.
  await waitFor(() => expect(getThreads).toHaveBeenCalledTimes(2));
  const expected = threadApiFilters(clickLandsOn(filters), false);
  const call = getThreads.mock.calls.find(
    ([params]) => JSON.stringify(params ?? {}) === JSON.stringify(expected)
  );
  return { call, expected };
};

beforeEach(() => {
  getThreads.mockReset();
  getThreads.mockResolvedValue({ success: true, data: [], pagination: { total: 3 } });
  getThreadBoard.mockReset();
  getThreadBoard.mockResolvedValue(null);
});

describe('Needs us count = the list its click opens', () => {
  it('🔴 a lens left over from before the click (KB only, received at) is gone from both', async () => {
    const filters = {
      ...defaultFilters,
      lifecycle: 'all',
      search: 'parcel',
      showKBOnly: true,
      receivedAt: 'help@example.com',
    } as FilterState;
    const { call, expected } = await countParams(filters);
    expect(JSON.stringify(expected)).not.toMatch(/showKBOnly|receivedAt/);
    expect(call, 'the count asks for the list the click opens').toBeDefined();
  });

  it('🔴 carries the search, as the click keeps it', async () => {
    const filters: FilterState = { ...defaultFilters, lifecycle: 'needs_us', search: 'parcel' };
    const { call, expected } = await countParams(filters);
    expect(JSON.stringify(expected)).toContain('parcel');
    expect(call, 'no count request with the search').toBeDefined();
    expect(call?.slice(1)).toEqual([1, 1]);
  });

  it('[control] the Signals filters stay out: the click drops them, so the count does too', async () => {
    const filters = {
      ...defaultFilters,
      lifecycle: 'all',
      search: 'parcel',
      aiState: 'needs_info',
      slaBreached: true,
    } as FilterState;
    const { call, expected } = await countParams(filters);
    expect(call, 'the Needs us count request').toBeDefined();
    // Control: the same filters with Signals on ARE a different request.
    const withSignals = JSON.stringify(
      threadApiFilters({ ...filters, lifecycle: 'needs_us' }, false)
    );
    expect(withSignals).not.toBe(JSON.stringify(expected));
    expect(JSON.stringify(call?.[0])).not.toContain('needs_info');
  });
});
