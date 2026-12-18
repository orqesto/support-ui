/**
 * While a bulk run works, and when it ends (review 5, MED-2):
 * - the confirm dialog ignores close requests (Esc, overlay click) as it already ignores Cancel;
 * - the rule for the selection: at the end, the run's OWN threads (fixed at the click) leave the
 *   selection; the threads of failed batches come back for the retry; a thread selected while the
 *   run worked stays selected.
 * Real selection hook + real runner. Invented data.
 */
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BulkAction } from '@/lib/bulkActions';

type Held = { ids: number[]; answer: () => void; fail: () => void };
const held: Held[] = [];
vi.mock('@/lib/api-client', () => ({
  apiClient: {
    post: (url: string, body: { action: BulkAction; ids: number[] }) => {
      if (url === '/api/messages/bulk/preview')
        return Promise.resolve({
          data: { success: true, data: { action: body.action, eligible: body.ids, refused: [] } },
        });
      return new Promise((resolve, reject) => {
        held.push({
          ids: body.ids,
          answer: () =>
            resolve({
              data: {
                success: true,
                data: { action: body.action, applied: body.ids, refused: [], failed: [] },
              },
            }),
          fail: () => reject(new Error('Network Error')),
        });
      });
    },
  },
}));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/services/assignment.service', () => ({
  assignmentService: { getAssignableUsers: () => Promise.resolve([]) },
}));

const { useBulkActionRunner } = await import('../../../hooks/useBulkActionRunner');
const { useBulkSelection } = await import('../useBulkSelection');
const { useBulkBatchRunStore } = await import('../../../stores/bulkBatchRunStore');
const { BulkConfirmDialog } = await import('../BulkConfirmDialog');

const range = (from: number, count: number) =>
  Array.from({ length: count }, (_, offset) => from + offset);
const flush = async () => {
  await act(async () => {
    for (let step = 0; step < 8; step += 1) await Promise.resolve();
  });
};
const answerNext = async () => {
  act(() => held.shift()?.answer());
  await flush();
};
const failNext = async () => {
  act(() => held.shift()?.fail());
  await flush();
};

/** The runner wired to the REAL selection hook, as MessagesPage + BulkDialogs wire it. */
const usePage = (action: BulkAction) => {
  const selection = useBulkSelection('scope');
  const [bulkAction, setBulkAction] = useState<BulkAction | null>(action);
  const run = useBulkActionRunner({
    bulkAction,
    setBulkAction,
    setBulkRunning: vi.fn(),
    kanbanRef: { current: null },
    bulkSelection: selection,
    bumpKanban: vi.fn(),
    fetchMessages: vi.fn(() => Promise.resolve()) as never,
    messagesPagination: { page: 1 } as never,
    orgCode: null,
  });
  return { selection, bulkAction, run };
};

beforeEach(() => {
  held.length = 0;
  sessionStorage.clear();
  useBulkBatchRunStore.getState().end();
});
afterEach(async () => {
  while (held.length > 0) await answerNext();
  cleanup();
});

describe('the confirm dialog while a run works', () => {
  const dialog = (running: boolean, onOpenChange: (open: boolean) => void) =>
    render(
      <BulkConfirmDialog
        open
        action="resolve"
        preview={{ action: 'resolve', eligible: range(1, 250), refused: [] }}
        selectedCount={250}
        running={running}
        batchProgress={{ action: 'resolve', batch: 2, of: 3, done: 100, total: 250 }}
        onOpenChange={onOpenChange}
        onConfirm={vi.fn()}
      />
    );

  it('ignores Esc and a click on the overlay, like the disabled Cancel', () => {
    const onOpenChange = vi.fn();
    dialog(true, onOpenChange);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    const overlay = screen.queryByRole('button', { name: 'Close dialog' });
    if (overlay) fireEvent.click(overlay);
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByText('Batch 2 of 3 · 100 of 250 threads done')).toBeInTheDocument();
  });

  it('CONTROL: not running, Esc closes it as before', () => {
    const onOpenChange = vi.fn();
    dialog(false, onOpenChange);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

describe('the selection when a run ends', () => {
  it('a thread selected while the run worked stays selected; the run’s own threads leave', async () => {
    const { result } = renderHook(() => usePage('resolve'));
    act(() => result.current.selection.selectMany(range(1, 250)));
    void result.current.run({});
    await flush();
    act(() => result.current.selection.selectMany([9001, 9002]));
    while (held.length > 0) await answerNext();
    expect(result.current.selection.selectedIds).toEqual([9001, 9002]);
  });

  it('a failed batch: its threads come back beside the new ones, and the action stays open', async () => {
    const { result } = renderHook(() => usePage('resolve'));
    act(() => result.current.selection.selectMany(range(1, 250)));
    void result.current.run({});
    await flush();
    act(() => result.current.selection.selectMany([9001]));
    await failNext(); // batch 1 of 3
    while (held.length > 0) await answerNext();
    expect([...result.current.selection.selectedIds].sort((left, right) => left - right)).toEqual([
      ...range(1, 100),
      9001,
    ]);
    expect(result.current.bulkAction).toBe('resolve');
  });

  it('the retry of a failed batch sends exactly its threads', async () => {
    const { result } = renderHook(() => usePage('resolve'));
    act(() => result.current.selection.selectMany(range(1, 250)));
    void result.current.run({});
    await flush();
    await answerNext();
    await failNext(); // batch 2 of 3
    await answerNext();
    expect(result.current.selection.selectedIds).toEqual(range(101, 100));
    void result.current.run({});
    await flush();
    expect(held.map((entry) => entry.ids)).toEqual([range(101, 100)]);
  });

  it('CONTROL: nothing selected meanwhile, a run that worked leaves nothing selected (as before)', async () => {
    const { result } = renderHook(() => usePage('mark_read'));
    act(() => result.current.selection.selectMany(range(1, 30)));
    void result.current.run({});
    await flush();
    await answerNext();
    expect(result.current.selection.selectedIds).toEqual([]);
    expect(result.current.bulkAction).toBeNull();
  });
});
