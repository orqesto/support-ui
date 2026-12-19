/**
 * A bulk Reanalyse over the server's 100-thread cap (owner decision 2026-12-18): the app splits it
 * into batches of 100, sent one after another, one progress panel, and each failed batch is
 * reported and stays selected — never a silent gap. The other actions: bulkBatchesAllActions.test.tsx.
 */
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Call = { url: string; ids: number[]; startedWhileOpen: number };
const calls: Call[] = [];
let open = 0;
/** Per run request: what the server answers (by batch index), or an Error to reject with. */
let runReply: (ids: number[], index: number) => unknown = () => undefined;
let previewReply: (ids: number[]) => unknown = () => undefined;
let progressReply: (ids: number[]) => unknown = () => undefined;
vi.mock('@/lib/api-client', () => ({
  apiClient: {
    post: async (url: string, body: { ids: number[] }) => {
      const runIndex = calls.filter((call) => call.url === url).length;
      calls.push({ url, ids: body.ids, startedWhileOpen: open });
      open += 1;
      // A real network wait, so two requests sent at once WOULD overlap.
      await new Promise((resolve) => setTimeout(resolve, 1));
      open -= 1;
      const reply =
        url === '/api/messages/bulk'
          ? runReply(body.ids, runIndex)
          : url === '/api/messages/bulk/preview'
            ? previewReply(body.ids)
            : progressReply(body.ids);
      if (reply instanceof Error) throw reply;
      return { data: reply };
    },
  },
}));
const toastError = vi.fn();
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: toastError } }));

const { previewSelection, toBatches, BULK_BATCH_SIZE } = await import(
  '../../../services/bulkBatches'
);
const { bulkService } = await import('../../../services/bulk.service');
const { useReanalyseRunStore } = await import('../../../stores/reanalyseRunStore');
const { useBulkActionRunner } = await import('../../../hooks/useBulkActionRunner');

const range = (from: number, count: number) =>
  Array.from({ length: count }, (_, offset) => from + offset);
const okRun = (ids: number[]) => ({
  success: true,
  data: { action: 'reanalyse', applied: ids, refused: [], failed: [] },
});

beforeEach(() => {
  calls.length = 0;
  open = 0;
  toastError.mockReset();
  sessionStorage.clear();
  useReanalyseRunStore.getState().dismiss();
});

const runSelection = async (action: 'reanalyse' | 'create_ticket', ids: number[]) => {
  const selection = {
    selectedIds: ids,
    clear: vi.fn(),
    deselectMany: vi.fn(),
    selectMany: vi.fn(),
  };
  const setBulkAction = vi.fn();
  const { result } = renderHook(() =>
    useBulkActionRunner({
      bulkAction: action,
      setBulkAction,
      setBulkRunning: vi.fn(),
      kanbanRef: { current: null },
      bulkSelection: selection as never,
      bumpKanban: vi.fn(),
      fetchMessages: vi.fn(() => Promise.resolve()) as never,
      messagesPagination: { page: 1 } as never,
      orgCode: null,
    })
  );
  await act(() => result.current({}));
  return { selection, setBulkAction };
};

describe('a bulk Reanalyse over 100 threads', () => {
  it('is sent as batches of 100, one after another, and one progress panel follows all of them', async () => {
    runReply = (ids) => okRun(ids);
    const ids = range(1, 250);
    await runSelection('reanalyse', ids);
    const runs = calls.filter((call) => call.url === '/api/messages/bulk');
    expect(runs.map((call) => call.ids.length)).toEqual([100, 100, 50]);
    expect(runs.flatMap((call) => call.ids)).toEqual(ids);
    // Never two at once: each batch starts only after the one before it answered.
    expect(runs.map((call) => call.startedWhileOpen)).toEqual([0, 0, 0]);
    expect(useReanalyseRunStore.getState().run?.ids).toEqual(ids);
    expect(toastError).not.toHaveBeenCalled();
  });

  it('a failed batch is reported, the others still run, and its threads stay selected', async () => {
    runReply = (ids, index) => (index === 1 ? new Error('Network Error') : okRun(ids));
    const ids = range(1, 300);
    const { selection, setBulkAction } = await runSelection('reanalyse', ids);
    const runs = calls.filter((call) => call.url === '/api/messages/bulk');
    expect(runs).toHaveLength(3);
    // The panel follows the two batches that were queued, not the failed one.
    expect(useReanalyseRunStore.getState().run?.ids).toEqual([
      ...range(1, 100),
      ...range(201, 100),
    ]);
    const reported = toastError.mock.calls.map((call) => String(call[0]));
    expect(reported).toContainEqual(
      '1 of 3 batches failed (100 threads, still selected): batch 2: Network Error.'
    );
    // The result line counts them as failed, so "done" is never said about them.
    expect(reported.some((text) => /100/.test(text) && /fail/i.test(text))).toBe(true);
    expect(selection.selectMany).toHaveBeenCalledWith(range(101, 100));
    expect(setBulkAction).not.toHaveBeenCalledWith(null);
  });

  it('a batch the server refuses (success: false) is reported too, never skipped silently', async () => {
    runReply = (ids, index) =>
      index === 0 ? { success: false, message: 'Not allowed' } : okRun(ids);
    await runSelection('reanalyse', range(1, 150));
    expect(toastError.mock.calls.map((call) => String(call[0]))).toContainEqual(
      '1 of 2 batches failed (100 threads, still selected): batch 1: Not allowed.'
    );
  });

  it('CONTROL: 100 threads or fewer is one request, as before; one ticket is never split', async () => {
    runReply = (ids) => okRun(ids);
    await runSelection('reanalyse', range(1, 100));
    expect(calls.filter((call) => call.url === '/api/messages/bulk')).toHaveLength(1);
    calls.length = 0;
    runReply = (ids) => ({
      success: true,
      data: { action: 'create_ticket', applied: ids, refused: [], failed: [] },
    });
    await runSelection('create_ticket', range(1, 150));
    const runs = calls.filter((call) => call.url === '/api/messages/bulk');
    expect(runs.map((call) => call.ids.length)).toEqual([150]);
  });
});

describe('the preview of a big selection', () => {
  it('Reanalyse: previewed in batches one after another and merged, so the bar offers it', async () => {
    previewReply = (ids) => ({
      success: true,
      data: {
        action: 'reanalyse',
        eligible: ids.filter((id) => id !== 150),
        refused: ids.includes(150) ? [{ id: 150, reason: 'in_flight' }] : [],
      },
    });
    const response = await previewSelection('reanalyse', range(1, 210));
    expect(calls.map((call) => call.ids.length)).toEqual([100, 100, 10]);
    expect(calls.map((call) => call.startedWhileOpen)).toEqual([0, 0, 0]);
    expect(response.success).toBe(true);
    expect(response.data?.eligible).toHaveLength(209);
    expect(response.data?.refused).toEqual([{ id: 150, reason: 'in_flight' }]);
  });

  it('one unanswered batch: the action is not offered (no half preview)', async () => {
    previewReply = (ids) =>
      ids[0] === 101
        ? { success: false }
        : { success: true, data: { action: 'reanalyse', eligible: ids, refused: [] } };
    expect((await previewSelection('reanalyse', range(1, 250))).success).toBe(false);
  });

  it('CONTROL: an action never split is not asked about a selection over the cap (the server refuses it)', async () => {
    previewReply = () => ({ success: false });
    expect((await previewSelection('create_ticket', range(1, 150))).success).toBe(false);
    expect(calls).toHaveLength(0);
    await previewSelection('create_ticket', range(1, 100));
    expect(calls.map((call) => call.ids.length)).toEqual([100]);
  });
});

describe('the progress of a run over 1,000 threads', () => {
  it('is checked in slices of 1,000 (the server cap) and added up into one answer', async () => {
    progressReply = (ids) => ({
      success: true,
      data: { total: ids.length, done: 10, pending: ids.length - 10, gone: 1, ratePerMinute: 30 },
    });
    const answer = await bulkService.reanalyseProgress(range(1, 2500));
    expect(calls.map((call) => call.ids.length)).toEqual([1000, 1000, 500]);
    expect(answer).toEqual({ total: 2500, done: 30, pending: 2470, gone: 3, ratePerMinute: 30 });
  });

  it('a run of 2,000 threads is followed whole (not cut to the last 1,000)', () => {
    useReanalyseRunStore.getState().track(range(1, 2000));
    expect(useReanalyseRunStore.getState().run?.ids).toHaveLength(2000);
  });

  it('CONTROL: batches are slices in order', () => {
    expect(toBatches(range(1, 5), 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(BULK_BATCH_SIZE).toBe(100);
  });
});
