/**
 * One id per bulk run, sent with every request of that run (`runId` in POST /api/messages/bulk):
 * the server can then tell one run of 250 split into 3 batches from 3 separate runs (the KB
 * summary bell of Resolve & save to KB counts the whole run). Previews carry none. Invented data.
 */
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BulkAction } from '@/lib/bulkActions';

type Sent = { url: string; body: Record<string, unknown> };
const sent: Sent[] = [];
vi.mock('@/lib/api-client', () => ({
  apiClient: {
    post: (url: string, body: Record<string, unknown>) => {
      sent.push({ url, body });
      const ids = body.ids as number[];
      return Promise.resolve({
        data:
          url === '/api/messages/bulk'
            ? {
                success: true,
                data: { action: body.action, applied: ids, refused: [], failed: [] },
              }
            : { success: true, data: { action: body.action, eligible: ids, refused: [] } },
      });
    },
  },
}));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const { useBulkActionRunner } = await import('../../../hooks/useBulkActionRunner');
const { previewSelection } = await import('../../../services/bulkBatches');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const range = (from: number, count: number) =>
  Array.from({ length: count }, (_, offset) => from + offset);
const runIds = () =>
  sent.filter((entry) => entry.url === '/api/messages/bulk').map((entry) => entry.body.runId);

const run = async (action: BulkAction, ids: number[]) => {
  const { result } = renderHook(() =>
    useBulkActionRunner({
      bulkAction: action,
      setBulkAction: vi.fn(),
      setBulkRunning: vi.fn(),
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
  await act(() => result.current({ title: 'Invented title' }));
};

beforeEach(() => {
  sent.length = 0;
  sessionStorage.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the run id', () => {
  it('every batch of one split run carries the SAME id, a UUID', async () => {
    await run('resolve_kb', range(1, 250));
    const ids = runIds();
    expect(ids).toHaveLength(3);
    expect(ids[0]).toMatch(UUID);
    expect(new Set(ids).size).toBe(1);
  });

  it('two runs carry different ids', async () => {
    await run('resolve', range(1, 150));
    await run('resolve', range(1, 150));
    const ids = runIds();
    expect(ids).toHaveLength(4);
    expect(ids[0]).toBe(ids[1]);
    expect(ids[2]).toBe(ids[3]);
    expect(ids[0]).not.toBe(ids[2]);
  });

  it('a run of 100 or fewer (one request) carries one too, and so does an action never split', async () => {
    await run('mark_read', range(1, 100));
    await run('create_ticket', range(1, 3));
    const ids = runIds();
    expect(ids).toHaveLength(2);
    for (const id of ids) expect(id).toMatch(UUID);
    expect(ids[0]).not.toBe(ids[1]);
  });

  it('CONTROL: a preview carries none', async () => {
    await previewSelection('resolve', range(1, 250));
    expect(sent.map((entry) => 'runId' in entry.body)).toEqual([false, false, false]);
  });

  it('a browser without crypto.randomUUID (no https): the run goes without one, as before', async () => {
    vi.stubGlobal('crypto', {});
    await run('resolve', range(1, 150));
    expect(sent.map((entry) => 'runId' in entry.body)).toEqual([false, false]);
  });
});
