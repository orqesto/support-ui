/**
 * "Reanalyse did not run" is said only in the tab that asked (release audit 2026-12-21, LOW-3).
 * `conversation:ai_reanalysis` goes to the whole workspace room, so every agent with the thread
 * open was told: for a colleague's bulk run, and for the automatic re-analysis after a customer's
 * reply (`not_queued` is sent for every trigger). The event does not say who asked; this tab knows
 * which threads it asked to reanalyse. Invented data.
 */
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Message } from '@/types';

const handlers = new Map<string, (data: unknown) => void>();
vi.mock('@/lib/socketManager', () => ({
  subscribeToEvent: (event: string, handler: (data: unknown) => void) =>
    handlers.set(event, handler),
  unsubscribeFromEvent: (event: string) => handlers.delete(event),
}));
const held: Array<() => void> = [];
vi.mock('@/lib/api-client', () => ({
  apiClient: {
    post: (_url: string, body: { ids: number[] }) =>
      new Promise((resolve) => {
        held.push(() =>
          resolve({
            data: {
              success: true,
              data: { action: 'reanalyse', applied: body.ids, refused: [], failed: [] },
            },
          })
        );
      }),
  },
}));
const toastWarning = vi.fn();
vi.mock('@/lib/toast', () => ({
  toast: { warning: toastWarning, success: vi.fn(), error: vi.fn() },
}));

const { useAiReanalysisSync } = await import('../useHeaderEffects');
const { useAuthStore } = await import('@/stores/authStore');
/** The person signed in to this tab. */
const ME = 5;
const { useBulkActionRunner } = await import('../../../hooks/useBulkActionRunner');

const flush = async () => {
  await act(async () => {
    for (let step = 0; step < 5; step += 1) await Promise.resolve();
  });
};

/** The thread panel of conversation `id`. */
const openThread = (id: number) =>
  renderHook(() =>
    useAiReanalysisSync({
      message: { id, metadata: {} } as unknown as Message,
      onRefresh: vi.fn(),
      setAiReanalysisInFlight: vi.fn(),
    })
  );
const failed = (
  conversationId: number,
  message: string,
  trigger = 'manual',
  actor: { actorUserId?: number } = {}
) =>
  act(() =>
    handlers.get('conversation:ai_reanalysis')?.({
      conversationId,
      organizationId: 1,
      trigger,
      state: 'failed',
      message,
      ...actor,
    })
  );
/** This tab's bulk Reanalyse of `ids`; the request stays open until `held` is answered. */
const reanalyseHere = (ids: number[]) => {
  const { result } = renderHook(() =>
    useBulkActionRunner({
      bulkAction: 'reanalyse',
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
  return result.current({});
};

beforeEach(() => {
  toastWarning.mockReset();
  held.length = 0;
  sessionStorage.clear();
  useAuthStore.setState({ user: { id: ME } as never });
});
afterEach(async () => {
  while (held.length > 0) {
    act(() => held.shift()?.());
    await flush();
  }
  cleanup();
});

describe('a thread this tab did not ask to reanalyse', () => {
  it("a colleague's bulk run: no toast", () => {
    openThread(9101);
    failed(9101, 'not_queued');
    failed(9101, 'in_spam');
    expect(toastWarning).not.toHaveBeenCalled();
  });

  it('a "quota" message (the backend never sends it): no toast', async () => {
    const run = reanalyseHere([9102]);
    act(() => held.shift()?.());
    await act(() => run);
    openThread(9102);
    failed(9102, 'quota');
    expect(toastWarning).not.toHaveBeenCalled();
  });
});

describe('a thread this tab asked to reanalyse', () => {
  it('the automatic re-analysis after a customer reply: no toast', async () => {
    const run = reanalyseHere([9103]);
    act(() => held.shift()?.());
    await act(() => run);
    openThread(9103);
    failed(9103, 'not_queued', 'tracking_page_reply');
    expect(toastWarning).not.toHaveBeenCalled();
  });

  it('CONTROL: its own run that skipped the thread says why', async () => {
    const run = reanalyseHere([9104, 9105]);
    act(() => held.shift()?.());
    await act(() => run);
    openThread(9104);
    failed(9104, 'in_spam');
    expect(toastWarning).toHaveBeenCalledWith(
      'Reanalyse did not run: this thread is in the spam lane.'
    );
  });

  // The event names who asked (`actorUserId`, backend follow-up of this audit). A colleague who
  // asked for the same thread later gets the result; this tab does not.
  it("a colleague's run of the same thread (the event names them): no toast", async () => {
    const run = reanalyseHere([9107]);
    act(() => held.shift()?.());
    await act(() => run);
    openThread(9107);
    failed(9107, 'in_spam', 'manual', { actorUserId: ME + 1 });
    expect(toastWarning).not.toHaveBeenCalled();
  });

  it('CONTROL: the event names this person: said', async () => {
    const run = reanalyseHere([9108]);
    act(() => held.shift()?.());
    await act(() => run);
    openThread(9108);
    failed(9108, 'in_spam', 'manual', { actorUserId: ME });
    expect(toastWarning).toHaveBeenCalledTimes(1);
  });

  it('CONTROL: "could not be queued" arrives while its request is still open: said', async () => {
    void reanalyseHere([9106]);
    await flush();
    openThread(9106);
    failed(9106, 'not_queued');
    expect(toastWarning).toHaveBeenCalledWith(
      'Reanalyse did not run: it could not be queued. Try again.'
    );
  });
});
