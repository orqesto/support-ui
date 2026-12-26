/**
 * Two count hooks asking in the same moment (the lane counts and the view pills) share ONE board
 * request, and each still reads back its own counts — never the other's. Before, each sent its own
 * board request 250 ms after the page opened (measured on a customer's deployment, 2026-12-24).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { FilterState } from '@/features/messages/stores/messagesStore';

type Board = { counts: Array<{ id: string; filters: Record<string, string> }> };
const boardCalls: Board[] = [];
let boardImpl: (board: Board) => Promise<unknown>;

vi.mock('@/services/message.service', () => ({
  messageService: {
    getThreadBoard: (board: Board) => {
      boardCalls.push(board);
      return boardImpl(board);
    },
    getThreads: vi.fn(),
  },
}));
vi.mock('@/hooks/useDepartmentContextKey', () => ({ useDepartmentContextKey: () => 'all' }));

/** A total that names its filters, so a count read back under the wrong pill shows. */
const totalFor = (filters: Record<string, string>) =>
  (filters.lifecycle === 'needs_us' ? 100 : 0) + (filters.lifecycle === 'awaiting' ? 7 : 0) + 1;
const answerByFilters = (board: Board) =>
  Promise.resolve({
    columns: {},
    counts: Object.fromEntries(
      board.counts.map(({ id, filters }) => [
        id,
        { pagination: { total: totalFor(filters), page: 1, limit: 1, totalPages: 1 } },
      ])
    ),
  });

const load = async () => {
  const { useThreadViewCounts, resetViewCountBatchForTests } = await import(
    '../useThreadViewCounts'
  );
  const { defaultFilters } = await import('@/features/messages/stores/messagesStore');
  resetViewCountBatchForTests();
  const base = defaultFilters;
  return { useThreadViewCounts, base };
};

beforeEach(() => {
  boardCalls.splice(0);
  boardImpl = answerByFilters;
});
afterEach(() => cleanup());

describe('useThreadViewCounts batching', () => {
  it('two hooks in the same moment send one board request and each gets its own counts', async () => {
    const { useThreadViewCounts, base } = await load();
    const lanes = [
      { key: 'needsUs', filters: { ...base, lifecycle: 'needs_us' } as FilterState },
      { key: 'spam', filters: { ...base, lifecycle: 'awaiting' } as FilterState },
    ];
    const pills = [
      // The same filters as the lane: asked once, answered to both.
      { key: 'all', filters: { ...base, lifecycle: 'needs_us' } as FilterState },
    ];
    const first = renderHook(() => useThreadViewCounts(lanes, 0));
    const second = renderHook(() => useThreadViewCounts(pills, 0));

    await waitFor(() => expect(Object.keys(second.result.current)).toEqual(['all']));
    await waitFor(() =>
      expect(Object.keys(first.result.current).sort()).toEqual(['needsUs', 'spam'])
    );
    expect(boardCalls).toHaveLength(1);
    // Three asked, two distinct.
    expect(boardCalls[0].counts).toHaveLength(2);

    const needsUs = totalFor(
      boardCalls[0].counts.find((count) => count.filters.lifecycle === 'needs_us')!.filters
    );
    const spam = totalFor(
      boardCalls[0].counts.find((count) => count.filters.lifecycle === 'awaiting')!.filters
    );
    // Control: the two totals differ, so a swap would show.
    expect(needsUs).not.toBe(spam);
    expect(first.result.current).toEqual({ needsUs, spam });
    expect(second.result.current).toEqual({ all: needsUs });
  });

  it('a failed board request leaves every count unknown, in both hooks', async () => {
    const { useThreadViewCounts, base } = await load();
    boardImpl = () => Promise.reject(new Error('down'));
    const reqs = [{ key: 'needsUs', filters: { ...base, lifecycle: 'needs_us' } as FilterState }];
    const first = renderHook(() => useThreadViewCounts(reqs, 0));
    const second = renderHook(() => useThreadViewCounts(reqs, 0));
    await waitFor(() => expect('needsUs' in first.result.current).toBe(true));
    await waitFor(() => expect('needsUs' in second.result.current).toBe(true));
    expect(first.result.current.needsUs).toBeUndefined();
    expect(second.result.current.needsUs).toBeUndefined();
    expect(boardCalls).toHaveLength(1);
  });

  it('a board answer without counts leaves the counts unknown and throws nothing', async () => {
    const { useThreadViewCounts, base } = await load();
    boardImpl = () => Promise.resolve({ columns: {} });
    const reqs = [{ key: 'needsUs', filters: { ...base, lifecycle: 'needs_us' } as FilterState }];
    const first = renderHook(() => useThreadViewCounts(reqs, 0));
    await waitFor(() => expect('needsUs' in first.result.current).toBe(true));
    expect(first.result.current.needsUs).toBeUndefined();
  });

  it('a hook that asks later still gets its own request (control: no lost batch)', async () => {
    const { useThreadViewCounts, base } = await load();
    const reqs = [{ key: 'spam', filters: { ...base, lifecycle: 'awaiting' } as FilterState }];
    const first = renderHook(() => useThreadViewCounts(reqs, 0));
    await waitFor(() => expect(first.result.current.spam).toBeDefined());
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    const second = renderHook(() => useThreadViewCounts(reqs, 0));
    await waitFor(() => expect(second.result.current.spam).toBeDefined());
    expect(boardCalls).toHaveLength(2);
  });
});
