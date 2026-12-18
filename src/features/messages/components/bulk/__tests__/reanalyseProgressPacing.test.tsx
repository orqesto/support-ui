/**
 * The Reanalyse panel's checks wait for each other (review 5, MED-1): the next check starts only
 * after the previous one answered (or timed out), so a check slower than the 10 s poll still
 * shows a count, and checks never pile up. New ids stop the check in flight: no further slice of
 * it is sent. Invented data.
 */
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let delayMs = 0;
/** Per-check answer delay and pending count by the ids sent (default: `delayMs`, all pending). */
let delayFor: ((ids: number[]) => number) | null = null;
let pendingFor: ((ids: number[]) => number) | null = null;
/** A server whose answer still lands after the request was aborted (the late-answer race). */
let ignoreAbort = false;
let open = 0;
let mostOpen = 0;
const sentSlices: number[][] = [];
const readOnly: unknown[] = [];
vi.mock('@/lib/api-client', () => ({
  apiClient: {
    post: (
      _url: string,
      body: { ids: number[] },
      config?: { signal?: AbortSignal; readOnly?: boolean }
    ) => {
      sentSlices.push(body.ids);
      readOnly.push(config?.readOnly);
      open += 1;
      mostOpen = Math.max(mostOpen, open);
      return new Promise((resolve, reject) => {
        const pending = pendingFor?.(body.ids) ?? body.ids.length;
        const timer = setTimeout(
          () => {
            open -= 1;
            resolve({
              data: {
                success: true,
                data: {
                  total: body.ids.length,
                  done: body.ids.length - pending,
                  pending,
                  gone: 0,
                  ratePerMinute: 10,
                },
              },
            });
          },
          delayFor?.(body.ids) ?? delayMs
        );
        if (ignoreAbort) return;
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
  delayFor = null;
  pendingFor = null;
  ignoreAbort = false;
  open = 0;
  mostOpen = 0;
  sentSlices.length = 0;
  readOnly.length = 0;
  sessionStorage.clear();
  useReanalyseRunStore.getState().dismiss();
});
afterEach(() => {
  useReanalyseRunStore.getState().dismiss();
  vi.useRealTimers();
});

describe('progress checks wait for each other', () => {
  it('a check that answers in 12 s still shows a count; a beat while it is in flight is skipped; never two at once', async () => {
    delayMs = 12_000;
    const { result } = renderHook(() => useReanalyseProgress());
    act(() => useReanalyseRunStore.getState().track(range(1, 40)));
    await advance(12_500);
    expect(result.current.progress?.total).toBe(40);
    await advance(60_000 - 12_500);
    // Beats every 10 s; one while a check is in flight is skipped: checks at 0, 20, 40 and 60 s
    // (each answers 12 s later), not one every 10 s.
    expect(sentSlices).toHaveLength(4);
    expect(mostOpen).toBe(1);
    expect(result.current.failed).toBe(false);
  });

  it('a check that does not answer in 30 s is stopped and counts as failed; checking goes on after it', async () => {
    delayMs = REANALYSE_CHECK_TIMEOUT_MS + 60_000;
    const { result } = renderHook(() => useReanalyseProgress());
    act(() => useReanalyseRunStore.getState().track(range(1, 40)));
    await advance(REANALYSE_CHECK_TIMEOUT_MS - 500);
    // Beats at 10 and 20 s were skipped: the first check is still in flight.
    expect(sentSlices).toHaveLength(1);
    delayMs = 0; // the next check answers at once
    await advance(1_000);
    // Stopped at 30 s; the 30 s beat sends the next check, which answers.
    expect(sentSlices).toHaveLength(2);
    expect(result.current.progress?.total).toBe(40);
    expect(mostOpen).toBe(1);
  });

  it('new ids stop the check in flight: its remaining slices are never sent', async () => {
    delayMs = 5_000;
    renderHook(() => useReanalyseProgress());
    act(() => useReanalyseRunStore.getState().track(range(1, 2500)));
    await advance(1_000); // slice 1 of 3 of the first check is out
    act(() => useReanalyseRunStore.getState().track(range(2501, 100)));
    await advance(15_500); // the new check's 3 slices, 5 s each
    const firstCheckSlices = sentSlices.filter((slice) => slice[0] === 1).length;
    // The first check sent only its first slice; the new check (2,600 ids) sent its 3.
    expect(firstCheckSlices).toBe(2);
    expect(sentSlices.map((slice) => slice.length)).toEqual([1000, 1000, 1000, 600]);
    expect(mostOpen).toBe(1);
  });

  it('CONTROL: a check that answers in 5 s shows a count, and the next follows on the next beat', async () => {
    delayMs = 5_000;
    const { result } = renderHook(() => useReanalyseProgress());
    act(() => useReanalyseRunStore.getState().track(range(1, 40)));
    await advance(6_000);
    expect(result.current.progress?.total).toBe(40);
    await advance(REANALYSE_POLL_MS);
    expect(sentSlices).toHaveLength(2);
    // A POST that only reads: the api-client holds it while the tab is idle.
    expect(readOnly).toEqual([true, true]);
  });
});

describe('a late answer of a check that was superseded (review 5 re-review, R7)', () => {
  it('does not overwrite the newer total', async () => {
    ignoreAbort = true; // its answer still lands after the abort
    delayFor = (ids) => (ids.length === 40 ? 5_000 : 1_000);
    const { result } = renderHook(() => useReanalyseProgress());
    act(() => useReanalyseRunStore.getState().track(range(1, 40), 'click-late'));
    await advance(1_000);
    act(() => useReanalyseRunStore.getState().track(range(41, 10), 'click-late'));
    await advance(1_500);
    expect(result.current.progress?.total).toBe(50);
    await advance(4_000); // the 40-id answer lands now
    expect(result.current.progress?.total).toBe(50);
  });

  it('a late "pending 0" of the OLD ids does not finish the run', async () => {
    ignoreAbort = true;
    delayFor = (ids) => (ids.length === 40 ? 5_000 : 1_000);
    pendingFor = (ids) => (ids.length === 40 ? 0 : ids.length);
    const { result } = renderHook(() => useReanalyseProgress());
    act(() => useReanalyseRunStore.getState().track(range(1, 40), 'click-old'));
    await advance(1_000);
    act(() => useReanalyseRunStore.getState().track(range(41, 10), 'click-old'));
    await advance(6_000);
    expect(useReanalyseRunStore.getState().finished).toBe(false);
    expect(result.current.progress?.pending).toBe(50);
  });
});
