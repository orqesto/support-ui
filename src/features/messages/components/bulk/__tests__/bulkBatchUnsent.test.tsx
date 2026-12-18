/**
 * A split bulk run whose page goes away mid-run: the batches not sent yet are never sent. While
 * any remain, the page asks before it is left (beforeunload); after a reload anyway, the threads
 * page says ONCE how many threads were never sent. Only the count and the action are stored.
 * Invented data.
 */
import { act, cleanup, render, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const KEY = 'odly.bulkUnsent';
const held: Array<() => void> = [];
vi.mock('@/lib/api-client', () => ({
  apiClient: {
    post: (_url: string, body: { ids: number[] }) =>
      new Promise((resolve) => {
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
/** Whether the page would ask "Leave site?" now. */
const asksBeforeLeaving = () => {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};
const stored = () => JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as unknown;

/** Load the page's modules as a fresh page load does. */
const loadPage = async () => {
  vi.resetModules();
  const { useBulkActionRunner } = await import('../../../hooks/useBulkActionRunner');
  const { useUnsentBatchNotice } = await import('../../../hooks/useUnsentBatchNotice');
  const { useBulkBatchRunStore } = await import('../../../stores/bulkBatchRunStore');
  const startRun = (ids: number[]) => {
    const { result } = renderHook(() =>
      useBulkActionRunner({
        bulkAction: 'resolve',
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
    const done = result.current({});
    return done;
  };
  const Page = () => {
    useUnsentBatchNotice();
    return null;
  };
  return { startRun, Page, useBulkBatchRunStore };
};

/** Finish whatever a test left running, so no page's "Leave site?" outlives it. */
const drain = async () => {
  while (held.length > 0) await answerNext();
};

beforeEach(() => {
  held.length = 0;
  toastError.mockReset();
  sessionStorage.clear();
});
afterEach(async () => {
  vi.restoreAllMocks();
  await drain();
  cleanup();
});

describe('while batches remain unsent', () => {
  it('the page asks before it is left, and keeps the unsent count; both stop once the last batch is sent', async () => {
    const page = await loadPage();
    expect(asksBeforeLeaving()).toBe(false);
    const run = page.startRun(range(1, 250));
    await flush();
    // Batch 1 of 3 is out: 150 threads are in batches not sent yet.
    expect(asksBeforeLeaving()).toBe(true);
    expect(stored()).toEqual({ action: 'resolve', unsent: 150 });
    await answerNext();
    expect(stored()).toEqual({ action: 'resolve', unsent: 50 });
    await answerNext();
    // Batch 3 of 3 is out: nothing is left unsent.
    expect(asksBeforeLeaving()).toBe(false);
    expect(stored()).toBeNull();
    await answerNext();
    await act(() => run);
    expect(asksBeforeLeaving()).toBe(false);
    expect(page.useBulkBatchRunStore.getState().progress).toBeNull();
  });

  it('CONTROL: a run of 100 or fewer is one request: no question, nothing stored', async () => {
    const page = await loadPage();
    void page.startRun(range(1, 100));
    await flush();
    expect(asksBeforeLeaving()).toBe(false);
    expect(stored()).toBeNull();
  });
});

describe('a reload mid-run', () => {
  it('says once how many threads were never sent', async () => {
    const before = await loadPage();
    void before.startRun(range(1, 250));
    await flush();
    await answerNext(); // batch 2 of 3 is out; 50 threads were never sent

    // The agent reloads anyway.
    const after = await loadPage();
    const view = render(<after.Page />);
    expect(toastError).toHaveBeenCalledTimes(1);
    expect(String(toastError.mock.calls[0][0])).toBe(
      'Resolve was cut short by a reload: 50 threads of the selection were never sent, and the ' +
        'batch being sent at that moment may not have finished. Select the threads again to finish.'
    );
    expect(sessionStorage.getItem(KEY)).toBeNull();
    // Said once: a second mount, or another reload, says nothing.
    view.unmount();
    render(<after.Page />);
    const third = await loadPage();
    render(<third.Page />);
    expect(toastError).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['not JSON', '{"action": "resolve"'],
    ['null', 'null'],
    ['a list', '["resolve", 5]'],
    ['an unknown action', JSON.stringify({ action: 'delete_all', unsent: 5 })],
    ['no count', JSON.stringify({ action: 'resolve' })],
    ['a zero count', JSON.stringify({ action: 'resolve', unsent: 0 })],
    ['a negative count', JSON.stringify({ action: 'resolve', unsent: -3 })],
    ['a fraction', JSON.stringify({ action: 'resolve', unsent: 2.5 })],
    ['a count as text', JSON.stringify({ action: 'resolve', unsent: '5' })],
  ])('%s stored: nothing said, no crash, and the value is removed', async (_name, raw) => {
    sessionStorage.setItem(KEY, raw);
    const page = await loadPage();
    render(<page.Page />);
    expect(toastError).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });
});

describe('storage that is blocked or full', () => {
  it('blocked: no crash, nothing said, and the run still runs and still asks before leaving', async () => {
    for (const method of ['getItem', 'setItem', 'removeItem'] as const) {
      vi.spyOn(Storage.prototype, method).mockImplementation(() => {
        throw new DOMException('blocked', 'SecurityError');
      });
    }
    const page = await loadPage();
    render(<page.Page />);
    expect(toastError).not.toHaveBeenCalled();
    void page.startRun(range(1, 250));
    await flush();
    expect(asksBeforeLeaving()).toBe(true);
    await drain();
    expect(asksBeforeLeaving()).toBe(false);
  });

  it('full on a later write: no OLDER count is left to be said after a reload', async () => {
    const page = await loadPage();
    void page.startRun(range(1, 350));
    await flush();
    expect(stored()).toEqual({ action: 'resolve', unsent: 250 });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    await answerNext();
    expect(sessionStorage.getItem(KEY)).toBeNull();
    expect(asksBeforeLeaving()).toBe(true);
  });
});
