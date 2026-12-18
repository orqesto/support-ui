/**
 * Every bulk action over the server's 100-thread cap is split into batches of 100 (owner decision
 * 2026-12-18), like Reanalyse: previewed in batches and merged, run batch after batch (never two
 * at once), each failed batch named in a message with its threads still selected, and the result
 * line counting them. The one action never split: create_ticket (one ticket for the whole
 * selection). Invented data.
 */
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BulkAction } from '@/lib/bulkActions';

type Call = { url: string; ids: number[]; options?: unknown; startedWhileOpen: number };
const calls: Call[] = [];
let open = 0;
let runReply: (ids: number[], index: number) => unknown = () => undefined;
let previewReply: (ids: number[]) => unknown = () => undefined;
vi.mock('@/lib/api-client', () => ({
  apiClient: {
    post: async (url: string, body: { ids: number[]; options?: unknown }) => {
      const index = calls.filter((call) => call.url === url).length;
      calls.push({ url, ids: body.ids, options: body.options, startedWhileOpen: open });
      open += 1;
      // A real network wait, so two requests sent at once WOULD overlap.
      await new Promise((resolve) => setTimeout(resolve, 1));
      open -= 1;
      const reply =
        url === '/api/messages/bulk' ? runReply(body.ids, index) : previewReply(body.ids);
      if (reply instanceof Error) throw reply;
      return { data: reply };
    },
  },
}));
const toastError = vi.fn();
const toastSuccess = vi.fn();
vi.mock('@/lib/toast', () => ({ toast: { success: toastSuccess, error: toastError } }));

const { previewSelection, BATCHED_ACTIONS, NOT_SPLIT } = await import(
  '../../../services/bulkBatches'
);
const { useReanalyseRunStore } = await import('../../../stores/reanalyseRunStore');
const { useBulkActionRunner } = await import('../../../hooks/useBulkActionRunner');

const range = (from: number, count: number) =>
  Array.from({ length: count }, (_, offset) => from + offset);
const runs = () => calls.filter((call) => call.url === '/api/messages/bulk');
const said = () =>
  [...toastError.mock.calls, ...toastSuccess.mock.calls].map((call) => String(call[0]));

/** The actions split like Reanalyse (Reanalyse itself: reanalyseBatches.test.tsx). */
const SPLIT: BulkAction[] = ['resolve', 'resolve_kb', 'spam', 'assign', 'mark_read', 'mark_unread'];
const OPTIONS: Partial<Record<BulkAction, Record<string, unknown>>> = {
  assign: { assigneeId: 7 },
  spam: { trainFilter: true },
};

beforeEach(() => {
  calls.length = 0;
  open = 0;
  toastError.mockReset();
  toastSuccess.mockReset();
  sessionStorage.clear();
  useReanalyseRunStore.getState().dismiss();
});

const runSelection = async (action: BulkAction, ids: number[]) => {
  const selection = {
    selectedIds: ids,
    clear: vi.fn(),
    deselectMany: vi.fn(),
    selectMany: vi.fn(),
  };
  const setBulkAction = vi.fn();
  const bumpKanban = vi.fn();
  const { result } = renderHook(() =>
    useBulkActionRunner({
      bulkAction: action,
      setBulkAction,
      setBulkRunning: vi.fn(),
      kanbanRef: { current: null },
      bulkSelection: selection as never,
      bumpKanban,
      fetchMessages: vi.fn(() => Promise.resolve()) as never,
      messagesPagination: { page: 1 } as never,
      orgCode: null,
    })
  );
  await act(() => result.current({ ...(OPTIONS[action] ?? {}), title: 'Invented title' } as never));
  return { selection, setBulkAction, bumpKanban };
};

const okRun = (action: BulkAction) => (ids: number[]) => ({
  success: true,
  data: {
    action,
    applied: ids,
    refused: [],
    failed: [],
    ...(action === 'resolve_kb' ? { kbJobsQueued: ids.length } : {}),
  },
});

describe('which actions are split', () => {
  it('every action but create_ticket; create_ticket says why', () => {
    expect([...BATCHED_ACTIONS].sort()).toEqual([...SPLIT, 'reanalyse'].sort());
    expect(NOT_SPLIT.create_ticket).toMatch(/one ticket/);
  });
});

describe.each(SPLIT)('%s over 100 threads', (action) => {
  it('is run as batches of 100, one after another, each with the same options; nothing joins the Reanalyse panel', async () => {
    runReply = okRun(action);
    const ids = range(1, 250);
    const { selection, setBulkAction } = await runSelection(action, ids);
    expect(runs().map((call) => call.ids.length)).toEqual([100, 100, 50]);
    expect(runs().flatMap((call) => call.ids)).toEqual(ids);
    expect(runs().map((call) => call.startedWhileOpen)).toEqual([0, 0, 0]);
    const sent = runs().map((call) => call.options as Record<string, unknown>);
    for (const options of sent) expect(options).toMatchObject(OPTIONS[action] ?? {});
    expect(toastError).not.toHaveBeenCalled();
    // The result line counts the whole selection, not the last batch.
    expect(toastSuccess.mock.calls.map((call) => String(call[0]))[0]).toMatch(/: 250 threads/);
    expect(selection.selectMany).not.toHaveBeenCalled();
    expect(setBulkAction).toHaveBeenCalledWith(null);
    expect(useReanalyseRunStore.getState().run).toBeNull();
  });

  it('a failed batch is named, the others still run, its threads stay selected and count as failed', async () => {
    runReply = (ids, index) =>
      index === 1 ? new Error('Network Error') : (okRun(action)(ids) as unknown);
    const { selection, setBulkAction, bumpKanban } = await runSelection(action, range(1, 250));
    expect(runs()).toHaveLength(3);
    expect(said()).toContainEqual(
      '1 of 3 batches failed (100 threads, still selected): batch 2: Network Error.'
    );
    expect(said().some((text) => /100 threads FAILED/.test(text))).toBe(true);
    expect(selection.selectMany).toHaveBeenCalledWith(range(101, 100));
    expect(setBulkAction).not.toHaveBeenCalledWith(null);
    // The board is read again, so cards moved ahead of a failed batch go back.
    expect(bumpKanban).toHaveBeenCalled();
  });

  it('is previewed in batches one after another and merged, so the bar offers it', async () => {
    previewReply = (ids) => ({
      success: true,
      data: {
        action,
        eligible: ids.filter((id) => id !== 120),
        refused: ids.includes(120) ? [{ id: 120, reason: 'already_resolved' }] : [],
      },
    });
    const response = await previewSelection(action, range(1, 230));
    expect(calls.map((call) => call.ids.length)).toEqual([100, 100, 30]);
    expect(calls.map((call) => call.startedWhileOpen)).toEqual([0, 0, 0]);
    expect(response.data?.eligible).toHaveLength(229);
    expect(response.data?.refused).toEqual([{ id: 120, reason: 'already_resolved' }]);
  });

  it('CONTROL: 100 threads or fewer is one request, as before', async () => {
    runReply = okRun(action);
    await runSelection(action, range(1, 100));
    expect(runs().map((call) => call.ids.length)).toEqual([100]);
  });
});

describe('details of a split run', () => {
  it('Resolve & save to KB: the capture count is added up over the batches', async () => {
    runReply = okRun('resolve_kb');
    await runSelection('resolve_kb', range(1, 250));
    expect(toastSuccess.mock.calls.map((call) => String(call[0]))[0]).toContain(
      'knowledge-base capture running for 250 threads'
    );
  });

  it('a preview whose selection changed meanwhile sends no more batches', async () => {
    previewReply = (ids) => ({
      success: true,
      data: { action: 'resolve', eligible: ids, refused: [] },
    });
    let wanted = true;
    const pending = previewSelection('resolve', range(1, 500), () => wanted);
    await new Promise((resolve) => setTimeout(resolve, 0));
    wanted = false;
    expect((await pending).success).toBe(false);
    expect(calls.length).toBeLessThan(5);
  });
});

describe('create_ticket is never split', () => {
  it('over 100: not previewed (the server refuses it), so the bar does not offer it', async () => {
    expect((await previewSelection('create_ticket', range(1, 250))).success).toBe(false);
    expect(calls).toHaveLength(0);
  });

  it('run over 100 anyway: ONE request, so the server refuses it whole; never a ticket per batch', async () => {
    runReply = () => ({ success: false, message: 'A bulk run is limited to 100 threads' });
    await runSelection('create_ticket', range(1, 250));
    expect(runs().map((call) => call.ids.length)).toEqual([250]);
    expect(said()).toContainEqual('The bulk action could not be run');
  });

  it('CONTROL: 100 or fewer is previewed and run as one request, as before', async () => {
    previewReply = (ids) => ({
      success: true,
      data: { action: 'create_ticket', eligible: ids, refused: [] },
    });
    expect((await previewSelection('create_ticket', range(1, 100))).success).toBe(true);
    runReply = (ids) => ({
      success: true,
      data: { action: 'create_ticket', applied: ids, refused: [], failed: [], ticketId: 9 },
    });
    await runSelection('create_ticket', range(1, 100));
    expect(runs().map((call) => call.ids.length)).toEqual([100]);
  });
});
