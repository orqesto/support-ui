/**
 * One split bulk run at a time per page load (release audit 2026-12-21, LOW-1). The run outlives
 * the Threads page: Back unmounts the page, the batches go on, and on return a second run could be
 * started. Both shared the one "Batch x of y" slot, the one unsent record and the one "Leave site?"
 * guard: the first run's end removed the guard and the record while the second still had batches
 * to send. While a split run is still sending, a new bulk run is refused and the agent is told
 * why. Invented data.
 */
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const posts: number[][] = [];
const held: Array<() => void> = [];
vi.mock('@/lib/api-client', () => ({
  apiClient: {
    post: (_url: string, body: { ids: number[] }) =>
      new Promise((resolve) => {
        posts.push(body.ids);
        held.push(() =>
          resolve({
            data: {
              success: true,
              data: { action: 'resolve', applied: body.ids, refused: [], failed: [] },
            },
          })
        );
      }),
  },
}));
const toastError = vi.fn();
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: toastError } }));

const range = (from: number, count: number) =>
  Array.from({ length: count }, (_, offset) => from + offset);
const flush = async () => {
  await act(async () => {
    for (let step = 0; step < 5; step += 1) await Promise.resolve();
  });
};
const answerNext = async () => {
  act(() => held.shift()?.());
  await flush();
};
const asksBeforeLeaving = () => {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

const { useBulkActionRunner } = await import('../../../hooks/useBulkActionRunner');
const { useBulkBatchRunStore } = await import('../../../stores/bulkBatchRunStore');

/** A Threads page mount that starts a run over `ids` (a new mount per run, as after Back). */
const startRun = (ids: number[]) => {
  const setBulkRunning = vi.fn();
  const { result } = renderHook(() =>
    useBulkActionRunner({
      bulkAction: 'resolve',
      setBulkAction: vi.fn(),
      setBulkRunning,
      kanbanRef: { current: null },
      bulkSelection: {
        selectedIds: ids,
        clear: vi.fn(),
        deselectMany: vi.fn(),
        selectMany: vi.fn(),
      } as never,
      bumpKanban: vi.fn(),
      fetchMessages: vi.fn(() => Promise.resolve()) as never,
      messagesPagination: { page: 1 } as never,
      orgCode: null,
    })
  );
  return { done: result.current({}), setBulkRunning };
};

beforeEach(() => {
  posts.length = 0;
  held.length = 0;
  toastError.mockReset();
  sessionStorage.clear();
});
afterEach(async () => {
  while (held.length > 0) await answerNext();
  cleanup();
});

describe('a second bulk run while a split run is still sending', () => {
  it('is refused: nothing of it is sent, the agent is told, and the first run keeps its guard', async () => {
    const first = startRun(range(1, 250));
    await flush();
    expect(posts).toHaveLength(1);

    const second = startRun(range(1001, 250));
    await flush();
    expect(posts).toHaveLength(1);
    expect(second.setBulkRunning).not.toHaveBeenCalled();
    expect(toastError).toHaveBeenCalledTimes(1);
    expect(String(toastError.mock.calls[0][0])).toBe(
      'A bulk action is still being sent (batch 1 of 3). Try again when it has finished.'
    );
    // The first run's numbers are the ones shown, and its guard holds until its last batch.
    expect(useBulkBatchRunStore.getState().progress).toMatchObject({ batch: 1, of: 3, total: 250 });
    expect(asksBeforeLeaving()).toBe(true);

    await answerNext();
    await answerNext();
    await answerNext();
    await act(() => first.done);
    expect(posts.flat()).toEqual(range(1, 250));
    expect(asksBeforeLeaving()).toBe(false);
  });

  it('CONTROL: once the split run has finished, the next run goes ahead', async () => {
    const first = startRun(range(1, 150));
    await flush();
    await answerNext();
    await answerNext();
    await act(() => first.done);

    const second = startRun(range(1001, 50));
    await flush();
    expect(posts).toHaveLength(3);
    expect(second.setBulkRunning).toHaveBeenCalledWith(true);
    expect(toastError).not.toHaveBeenCalled();
  });
});
