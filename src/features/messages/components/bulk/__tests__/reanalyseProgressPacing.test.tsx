/**
 * The Reanalyse panel's checks wait for each other (review 5, MED-1): the next check starts only
 * after the previous one answered (or timed out), so a check slower than the 10 s poll still
 * shows a count, and checks never pile up. New ids stop the check in flight: no further slice of
 * it is sent. Invented data.
 */
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let delayMs = 0;
let open = 0;
let mostOpen = 0;
const sentSlices: number[][] = [];
vi.mock('@/lib/api-client', () => ({
  apiClient: {
    post: (_url: string, body: { ids: number[] }, config?: { signal?: AbortSignal }) => {
      sentSlices.push(body.ids);
      open += 1;
      mostOpen = Math.max(mostOpen, open);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          open -= 1;
          resolve({
            data: {
              success: true,
              data: {
                total: body.ids.length,
                done: 0,
                pending: body.ids.length,
                gone: 0,
                ratePerMinute: 10,
              },
            },
          });
        }, delayMs);
        config?.signal?.addEventListener('abort', () => {
          clearTimeout(timer);
          open -= 1;
          reject(new DOMException('aborted', 'AbortError'));
        });
      });
    },
  },
}));

const { useReanalyseProgress, REANALYSE_POLL_MS, REANALYSE_CHECK_TIMEOUT_MS } = await import(
  '../../../hooks/useReanalyseProgress'
);
const { useReanalyseRunStore } = await import('../../../stores/reanalyseRunStore');

const range = (from: number, count: number) =>
  Array.from({ length: count }, (_, offset) => from + offset);
/**
 * Time passes in steps of at most 500 ms, each in its own act(): React then runs effects between
 * steps, as a browser does. One big act() would hold every re-render until its end and hide a
 * check cancelled by the next tick.
 */
const advance = async (ms: number) => {
  for (let left = ms; left > 0; left -= 500) {
    await act(async () => vi.advanceTimersByTimeAsync(Math.min(500, left)));
  }
};

beforeEach(() => {
  vi.useFakeTimers();
  delayMs = 0;
  open = 0;
  mostOpen = 0;
  sentSlices.length = 0;
  sessionStorage.clear();
  useReanalyseRunStore.getState().dismiss();
});
afterEach(() => {
  useReanalyseRunStore.getState().dismiss();
  vi.useRealTimers();
});

describe('progress checks wait for each other', () => {
  it('a check that answers in 12 s still shows a count; the next starts 10 s after it; never two at once', async () => {
    delayMs = 12_000;
    const { result } = renderHook(() => useReanalyseProgress());
    act(() => useReanalyseRunStore.getState().track(range(1, 40)));
    await advance(12_500);
    expect(result.current.progress?.total).toBe(40);
    await advance(60_000 - 12_500);
    // 0 → 12 s answer, 22 → 34 s, 44 → 56 s: three checks in 60 s, not six.
    expect(sentSlices).toHaveLength(3);
    expect(mostOpen).toBe(1);
    expect(result.current.failed).toBe(false);
  });

  it('a check that does not answer in 30 s is stopped and counts as failed; checking goes on after it', async () => {
    delayMs = REANALYSE_CHECK_TIMEOUT_MS + 60_000;
    const { result } = renderHook(() => useReanalyseProgress());
    act(() => useReanalyseRunStore.getState().track(range(1, 40)));
    await advance(REANALYSE_CHECK_TIMEOUT_MS + 1);
    expect(open).toBe(0);
    delayMs = 0;
    await advance(REANALYSE_POLL_MS);
    expect(result.current.progress?.total).toBe(40);
    expect(mostOpen).toBe(1);
  });

  it('new ids stop the check in flight: its remaining slices are never sent', async () => {
    delayMs = 5_000;
    renderHook(() => useReanalyseProgress());
    act(() => useReanalyseRunStore.getState().track(range(1, 2500)));
    await advance(1_000); // slice 1 of 3 of the first check is out
    act(() => useReanalyseRunStore.getState().track(range(2501, 100)));
    await advance(20_000);
    const firstCheckSlices = sentSlices.filter((slice) => slice[0] === 1).length;
    // The first check sent only its first slice; the new check (2,600 ids) sent its 3.
    expect(firstCheckSlices).toBe(2);
    expect(sentSlices.map((slice) => slice.length)).toEqual([1000, 1000, 1000, 600]);
    expect(mostOpen).toBe(1);
  });

  it('CONTROL: a check that answers in 5 s shows a count, and the next follows 10 s later', async () => {
    delayMs = 5_000;
    const { result } = renderHook(() => useReanalyseProgress());
    act(() => useReanalyseRunStore.getState().track(range(1, 40)));
    await advance(6_000);
    expect(result.current.progress?.total).toBe(40);
    await advance(REANALYSE_POLL_MS);
    expect(sentSlices).toHaveLength(2);
  });
});
