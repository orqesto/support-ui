/**
 * Hide on the Reanalyse panel holds for the whole split run (review 5, LOW-1): the later batches
 * of the same click do not bring the panel back (they used to, with only the later batches in the
 * total). A NEW click shows the panel again. Invented data.
 */
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const held: Array<() => void> = [];
vi.mock('@/lib/api-client', () => ({
  apiClient: {
    post: (url: string, body: { ids: number[] }) => {
      if (url === '/api/messages/bulk/reanalyse-progress')
        return Promise.resolve({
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
      return new Promise((resolve) => {
        held.push(() =>
          resolve({
            data: {
              success: true,
              data: { action: 'reanalyse', applied: body.ids, refused: [], failed: [] },
            },
          })
        );
      });
    },
  },
}));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const { useBulkActionRunner } = await import('../../../hooks/useBulkActionRunner');
const { useReanalyseProgress } = await import('../../../hooks/useReanalyseProgress');
const { useReanalyseRunStore } = await import('../../../stores/reanalyseRunStore');

const range = (from: number, count: number) =>
  Array.from({ length: count }, (_, offset) => from + offset);
const flush = async () => {
  await act(async () => {
    for (let step = 0; step < 8; step += 1) await Promise.resolve();
  });
};
const answerNext = async () => {
  act(() => held.shift()?.());
  await flush();
};

const renderPage = () =>
  renderHook(
    ({ ids }: { ids: number[] }) => ({
      run: useBulkActionRunner({
        bulkAction: 'reanalyse',
        setBulkAction: vi.fn(),
        setBulkRunning: vi.fn(),
        kanbanRef: { current: null },
        bulkSelection: {
          selectedIds: ids,
          clear: vi.fn(),
          selectMany: vi.fn(),
          deselectMany: vi.fn(),
        } as never,
        bumpKanban: vi.fn(),
        fetchMessages: vi.fn(() => Promise.resolve()) as never,
        messagesPagination: { page: 1 } as never,
        orgCode: null,
      }),
      panel: useReanalyseProgress(),
    }),
    { initialProps: { ids: range(1, 300) } }
  );

beforeEach(() => {
  held.length = 0;
  sessionStorage.clear();
  useReanalyseRunStore.getState().dismiss();
});
afterEach(async () => {
  while (held.length > 0) await answerNext();
  useReanalyseRunStore.getState().dismiss();
});

describe('Hide during a split Reanalyse', () => {
  it('holds for the later batches of the same run', async () => {
    const { result } = renderPage();
    void result.current.run({});
    await flush();
    await answerNext(); // batch 1 queued: the panel follows it
    expect(result.current.panel.active).toBe(true);
    act(() => result.current.panel.dismiss());
    await answerNext(); // batch 2
    await answerNext(); // batch 3
    expect(result.current.panel.active).toBe(false);
    expect(useReanalyseRunStore.getState().run).toBeNull();
  });

  it('a NEW run shows the panel again', async () => {
    const { result, rerender } = renderPage();
    void result.current.run({});
    await flush();
    await answerNext();
    act(() => result.current.panel.dismiss());
    await answerNext();
    await answerNext();
    rerender({ ids: range(501, 40) });
    void result.current.run({});
    await flush();
    await answerNext();
    expect(result.current.panel.active).toBe(true);
    expect(useReanalyseRunStore.getState().run?.ids).toEqual(range(501, 40));
  });

  it('CONTROL: not hidden, the panel follows all 300 threads of the run', async () => {
    const { result } = renderPage();
    void result.current.run({});
    await flush();
    while (held.length > 0) await answerNext();
    expect(result.current.panel.active).toBe(true);
    expect(useReanalyseRunStore.getState().run?.ids).toHaveLength(300);
  });
});
