/**
 * Two documented rules that no test protected (review 5, LOW-2: mutations that passed every test):
 * - the Reanalyse pace keeps the FIRST check (reanalyseRunStore `keepSamples`), so the pace is the
 *   whole run's, not a rolling window of the latest 20 checks;
 * - the bulk bar's preview stops sending an old selection's remaining batches once the selection
 *   changed (useBulkSelection passes `() => !cancelled`), through the real hook.
 * Invented data.
 */
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Held = { ids: number[]; answer: () => void };
const held: Held[] = [];
const previewCalls: number[][] = [];
vi.mock('@/lib/api-client', () => ({
  apiClient: {
    post: (_url: string, body: { action: string; ids: number[] }) => {
      previewCalls.push(body.ids);
      return new Promise((resolve) => {
        held.push({
          ids: body.ids,
          answer: () =>
            resolve({
              data: {
                success: true,
                data: { action: body.action, eligible: body.ids, refused: [] },
              },
            }),
        });
      });
    },
  },
}));

const { useReanalyseRunStore, MAX_SAMPLES } = await import('../../../stores/reanalyseRunStore');
const { useBulkSelection } = await import('../useBulkSelection');

const range = (from: number, count: number) =>
  Array.from({ length: count }, (_, offset) => from + offset);
const wait = async (ms: number) => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
};

beforeEach(() => {
  held.length = 0;
  previewCalls.length = 0;
  sessionStorage.clear();
  useReanalyseRunStore.getState().dismiss();
});

describe('the Reanalyse pace keeps the first check', () => {
  it('after 25 checks: the first one and the latest 19 are kept', () => {
    const store = useReanalyseRunStore.getState();
    store.track(range(1, 40));
    for (let check = 0; check < 25; check += 1)
      useReanalyseRunStore.getState().addSample({ at: 1_000 + check * 10_000, done: check });
    const samples = useReanalyseRunStore.getState().run?.samples ?? [];
    expect(samples).toHaveLength(MAX_SAMPLES);
    expect(samples[0]).toEqual({ at: 1_000, done: 0 });
    expect(samples.slice(1).map((sample) => sample.done)).toEqual(range(6, 19));
  });
});

describe('a changed selection stops the old preview', () => {
  it('no further batch of the old selection is sent once it changed', async () => {
    const { result } = renderHook(() => useBulkSelection('scope'));
    act(() => result.current.selectMany(range(1, 500)));
    await wait(300); // the 250 ms debounce: batch 1 of each split action is out
    const firstRound = previewCalls.length;
    expect(firstRound).toBeGreaterThan(0);
    expect(previewCalls.every((ids) => ids[0] === 1)).toBe(true);

    // The agent changes the selection while those are in flight.
    act(() => {
      result.current.deselectMany(range(1, 500));
      result.current.selectMany([9001]);
    });
    const old = held.splice(0, firstRound);
    act(() => {
      for (const entry of old) entry.answer();
    });
    await wait(300);
    // Batch 2 of the old selection (ids from 101) was never sent.
    expect(previewCalls.filter((ids) => ids[0] === 101)).toHaveLength(0);
    // CONTROL: the new selection was previewed.
    expect(previewCalls.some((ids) => ids.length === 1 && ids[0] === 9001)).toBe(true);
  });
});
