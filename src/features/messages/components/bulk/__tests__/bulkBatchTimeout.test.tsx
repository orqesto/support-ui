/**
 * A bulk request that never answers (review 5 re-review, LOW-R1): the app stops waiting after
 * 3 min (BULK_REQUEST_TIMEOUT_MS) and aborts it. A batch then fails as "timed out", its threads
 * stay selected, and the run goes on with the next batch. When the run ends, the confirm dialog
 * can be closed again (it ignores Esc while a run works). Invented data.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BulkAction } from '@/lib/bulkActions';

/** Which run requests (by their index) never answer. */
let hangs = new Set<number>();
const sent: Array<{ ids: number[]; aborted: boolean; signal?: AbortSignal }> = [];
vi.mock('@/lib/api-client', () => ({
  apiClient: {
    post: (
      _url: string,
      body: { action: BulkAction; ids: number[] },
      config?: { signal?: AbortSignal }
    ) => {
      const entry = { ids: body.ids, aborted: false, signal: config?.signal };
      const index = sent.length;
      sent.push(entry);
      if (!hangs.has(index))
        return Promise.resolve({
          data: {
            success: true,
            data: { action: body.action, applied: body.ids, refused: [], failed: [] },
          },
        });
      return new Promise((_resolve, reject) => {
        config?.signal?.addEventListener('abort', () => {
          entry.aborted = true;
          reject(Object.assign(new Error('canceled'), { name: 'CanceledError' }));
        });
      });
    },
  },
}));
const toastError = vi.fn();
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: toastError } }));
vi.mock('@/services/assignment.service', () => ({
  assignmentService: { getAssignableUsers: () => Promise.resolve([]) },
}));

const { useBulkActionRunner } = await import('../../../hooks/useBulkActionRunner');
const { useBulkBatchRunStore } = await import('../../../stores/bulkBatchRunStore');
const { BULK_REQUEST_TIMEOUT_MS } = await import('../../../services/bulkBatches');
const { BulkConfirmDialog } = await import('../BulkConfirmDialog');

const range = (from: number, count: number) =>
  Array.from({ length: count }, (_, offset) => from + offset);
const advance = async (ms: number) => {
  for (let left = ms; left > 0; left -= 10_000) {
    await act(async () => vi.advanceTimersByTimeAsync(Math.min(10_000, left)));
  }
};

const selectMany = vi.fn();
const onOpenChange = vi.fn();
const Page = ({ ids }: { ids: number[] }) => {
  const [running, setRunning] = useState(false);
  const batchProgress = useBulkBatchRunStore((state) => state.progress);
  const run = useBulkActionRunner({
    bulkAction: 'resolve',
    setBulkAction: vi.fn(),
    setBulkRunning: setRunning,
    kanbanRef: { current: null },
    bulkSelection: { selectedIds: ids, selectMany, deselectMany: vi.fn(), clear: vi.fn() } as never,
    bumpKanban: vi.fn(),
    fetchMessages: vi.fn(() => Promise.resolve()) as never,
    messagesPagination: { page: 1 } as never,
    orgCode: null,
  });
  return (
    <BulkConfirmDialog
      open
      action="resolve"
      preview={{ action: 'resolve', eligible: ids, refused: [] }}
      selectedCount={ids.length}
      running={running}
      batchProgress={batchProgress}
      onOpenChange={onOpenChange}
      onConfirm={(values) => void run(values)}
    />
  );
};
const pressEscape = () =>
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });

beforeEach(() => {
  vi.useFakeTimers();
  hangs = new Set();
  sent.length = 0;
  toastError.mockReset();
  selectMany.mockReset();
  onOpenChange.mockReset();
  sessionStorage.clear();
  useBulkBatchRunStore.getState().end();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('a batch that never answers', () => {
  it('is stopped after 3 min, fails as "timed out", stays selected, and the run goes on', async () => {
    hangs = new Set([1]); // batch 2 of 3
    render(<Page ids={range(1, 250)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Resolve 250' }));
    await advance(BULK_REQUEST_TIMEOUT_MS - 10_000);
    // CONTROL: before the 3 min, the run still waits for batch 2.
    expect(sent).toHaveLength(2);
    pressEscape();
    expect(onOpenChange).not.toHaveBeenCalled();

    await advance(20_000);
    expect(sent[1].aborted).toBe(true);
    expect(sent.map((entry) => entry.ids.length)).toEqual([100, 100, 50]);
    const said = toastError.mock.calls.map((call) => String(call[0]));
    expect(said).toContainEqual(
      '1 of 3 batches failed (100 threads, still selected): batch 2: timed out after 3 min.'
    );
    expect(said.some((text) => text.includes('100 threads FAILED'))).toBe(true);
    expect(selectMany).toHaveBeenCalledWith(range(101, 100));

    // The run is over: the dialog can be closed again.
    pressEscape();
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('a run of 100 or fewer that never answers is stopped too, and says so', async () => {
    hangs = new Set([0]);
    render(<Page ids={range(1, 40)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Resolve 40' }));
    await advance(BULK_REQUEST_TIMEOUT_MS + 10_000);
    expect(sent[0].aborted).toBe(true);
    expect(toastError).toHaveBeenCalledWith(
      'The bulk action timed out after 3 min. It may still finish on the server; the threads stay selected.'
    );
    pressEscape();
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

describe('a batch that answers (review 5 re-review 2, Q1)', () => {
  it('has its 3 min timer cleared: it is never aborted later', async () => {
    render(<Page ids={range(1, 250)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Resolve 250' }));
    await advance(10_000);
    expect(sent).toHaveLength(3);
    expect(sent.every((entry) => entry.signal !== undefined)).toBe(true);
    await advance(BULK_REQUEST_TIMEOUT_MS * 2);
    expect(sent.some((entry) => entry.signal?.aborted)).toBe(false);
  });
});
