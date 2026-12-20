/**
 * A split bulk run (over 100 threads) says how far it has got while it works: the confirm dialog
 * shows "Batch 2 of 3 · 100 of 250 threads done" and a bar, not a bare "Working…". Invented data.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BulkAction } from '@/lib/bulkActions';

/** Each run request waits here until the test answers it. */
const held: Array<{ ids: number[]; answer: () => void }> = [];
vi.mock('@/lib/api-client', () => ({
  apiClient: {
    post: (_url: string, body: { ids: number[] }) =>
      new Promise((resolve) => {
        held.push({
          ids: body.ids,
          answer: () =>
            resolve({
              data: {
                success: true,
                data: { action: 'resolve', applied: body.ids, refused: [], failed: [] },
              },
            }),
        });
      }),
  },
}));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/services/assignment.service', () => ({
  assignmentService: { getAssignableUsers: () => Promise.resolve([]) },
}));

const { useBulkActionRunner } = await import('../../../hooks/useBulkActionRunner');
const { useBulkBatchRunStore } = await import('../../../stores/bulkBatchRunStore');
const { BulkConfirmDialog } = await import('../BulkConfirmDialog');

const range = (from: number, count: number) =>
  Array.from({ length: count }, (_, offset) => from + offset);

const flush = async () => {
  await act(async () => {
    for (let step = 0; step < 5; step += 1) await Promise.resolve();
  });
};

/** The threads page's wiring, as BulkDialogs does it: the runner and the dialog it drives. */
const Page = ({ action, ids }: { action: BulkAction; ids: number[] }) => {
  const [running, setRunning] = useState(false);
  const batchProgress = useBulkBatchRunStore((state) => state.progress);
  const run = useBulkActionRunner({
    bulkAction: action,
    setBulkAction: vi.fn(),
    setBulkRunning: setRunning,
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
  });
  return (
    <BulkConfirmDialog
      open
      action={action}
      preview={{ action, eligible: ids, refused: [] }}
      selectedCount={ids.length}
      running={running}
      batchProgress={batchProgress}
      onOpenChange={() => undefined}
      onConfirm={(values) => void run(values)}
    />
  );
};

const answerNext = async () => {
  act(() => held.shift()?.answer());
  await flush();
};

beforeEach(() => {
  held.length = 0;
  sessionStorage.clear();
  useBulkBatchRunStore.getState().end();
});
afterEach(cleanup);

describe('a split run says how far it has got', () => {
  it('Resolve of 250: batch 1 of 3, then 2 of 3 with 100 done, then 3 of 3; gone when the run ends', async () => {
    render(<Page action="resolve" ids={range(1, 250)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Resolve 250' }));
    await flush();
    expect(screen.getByText('Batch 1 of 3 · 0 of 250 threads done')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Resolve progress' })).toBeInTheDocument();
    await answerNext();
    expect(screen.getByText('Batch 2 of 3 · 100 of 250 threads done')).toBeInTheDocument();
    await answerNext();
    expect(screen.getByText('Batch 3 of 3 · 200 of 250 threads done')).toBeInTheDocument();
    await answerNext();
    expect(screen.queryByText(/Batch \d+ of 3/)).not.toBeInTheDocument();
    expect(useBulkBatchRunStore.getState().progress).toBeNull();
  });

  it('CONTROL: 100 threads or fewer is one request and shows no batch line', async () => {
    render(<Page action="resolve" ids={range(1, 100)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Resolve 100' }));
    await flush();
    expect(held).toHaveLength(1);
    expect(screen.queryByText(/Batch/)).not.toBeInTheDocument();
    await answerNext();
  });
});
