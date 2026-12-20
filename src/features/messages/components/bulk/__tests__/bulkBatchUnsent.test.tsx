/**
 * A split bulk run whose page goes away mid-run: the batches not sent yet are never sent. While
 * any remain, the page asks before it is left (beforeunload); after a reload anyway, the threads
 * page says ONCE how many threads were never sent. Only the count and the action are stored.
 * A duplicated tab (it copies sessionStorage) says nothing while the original still sends: it asks
 * over a BroadcastChannel first. Invented data.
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

/**
 * Every BroadcastChannel a page opens, so a test can end a page load: a reloaded or closed page
 * no longer answers. (A module reset keeps the old page's code alive; a real reload does not.)
 */
const RealChannel = globalThis.BroadcastChannel;
const opened: TrackedChannel[] = [];
class TrackedChannel extends RealChannel {
  closed = false;
  constructor(name: string) {
    super(name);
    opened.push(this);
  }
  close() {
    this.closed = true;
    super.close();
  }
}
/** The page loads so far are gone (reloaded or closed): their channels are closed. */
const pagesGone = () => {
  for (const channel of opened.splice(0)) channel.close();
};
/** Waits out the page's "is that run still sending?" question. */
const settle = async () => {
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, UNSENT_ASK_WAIT_MS + 100)));
};
const { UNSENT_ASK_WAIT_MS } = await import('../../../stores/bulkBatchRunStore');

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
  vi.stubGlobal('BroadcastChannel', TrackedChannel);
  held.length = 0;
  toastError.mockReset();
  sessionStorage.clear();
});
afterEach(async () => {
  vi.restoreAllMocks();
  await drain();
  pagesGone();
  vi.unstubAllGlobals();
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
    expect(stored()).toMatchObject({ action: 'resolve', unsent: 150 });
    await answerNext();
    expect(stored()).toMatchObject({ action: 'resolve', unsent: 50 });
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
    pagesGone();
    const after = await loadPage();
    const view = render(<after.Page />);
    await settle();
    expect(toastError).toHaveBeenCalledTimes(1);
    expect(String(toastError.mock.calls[0][0])).toBe(
      'Resolve was cut short by a reload: 50 threads of the selection were never sent, and the ' +
        'batch being sent at that moment may not have finished. Select the threads again to finish.'
    );
    expect(sessionStorage.getItem(KEY)).toBeNull();
    // Said once: a second mount, or another reload, says nothing.
    view.unmount();
    render(<after.Page />);
    pagesGone();
    const third = await loadPage();
    render(<third.Page />);
    await settle();
    expect(toastError).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['not JSON', '{"action": "resolve"'],
    ['null', 'null'],
    ['a list', '["resolve", 5]'],
    ['no page-load id', JSON.stringify({ action: 'resolve', unsent: 5 })],
    [
      'an unknown action',
      JSON.stringify({ action: 'delete_all', unsent: 5, load: 'an-earlier-load' }),
    ],
    ['no count', JSON.stringify({ action: 'resolve', load: 'an-earlier-load' })],
    ['a zero count', JSON.stringify({ action: 'resolve', unsent: 0, load: 'an-earlier-load' })],
    [
      'a negative count',
      JSON.stringify({ action: 'resolve', unsent: -3, load: 'an-earlier-load' }),
    ],
    ['a fraction', JSON.stringify({ action: 'resolve', unsent: 2.5, load: 'an-earlier-load' })],
    [
      'a count as text',
      JSON.stringify({ action: 'resolve', unsent: '5', load: 'an-earlier-load' }),
    ],
  ])('%s stored: nothing said, no crash, and the value is removed', async (_name, raw) => {
    sessionStorage.setItem(KEY, raw);
    const page = await loadPage();
    render(<page.Page />);
    expect(toastError).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });
});

describe('in-app navigation mid-run is not a reload (review 5, MED-3)', () => {
  it('the threads page mounted again in the SAME page load (Back, then Forward) says nothing; the run goes on', async () => {
    const page = await loadPage();
    void page.startRun(range(1, 250));
    await flush(); // batch 1 of 3 is out
    const view = render(<page.Page />); // the threads page, mounted again by in-app navigation
    expect(toastError).not.toHaveBeenCalled();
    view.unmount();
    render(<page.Page />);
    expect(toastError).not.toHaveBeenCalled();
    // The record stays for a real reload, and the run keeps sending.
    expect(stored()).toMatchObject({ action: 'resolve', unsent: 150 });
    await answerNext();
    expect(held).toHaveLength(1);
  });

  it('CONTROL: a real reload after that still says it, once', async () => {
    const before = await loadPage();
    void before.startRun(range(1, 250));
    await flush();
    render(<before.Page />);
    pagesGone();
    const after = await loadPage();
    render(<after.Page />);
    await settle();
    expect(toastError).toHaveBeenCalledTimes(1);
    expect(String(toastError.mock.calls[0][0])).toContain('150 threads of the selection');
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
    expect(stored()).toMatchObject({ action: 'resolve', unsent: 250 });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    await answerNext();
    expect(sessionStorage.getItem(KEY)).toBeNull();
    expect(asksBeforeLeaving()).toBe(true);
  });
});

describe('a duplicated tab while the original still sends (review 5 re-review, LOW-R2)', () => {
  it('the copy says nothing; once the original is gone, a reload of it still says it', async () => {
    const original = await loadPage();
    void original.startRun(range(1, 350));
    await flush(); // batch 1 of 4 is out; the record says 250 unsent

    // Duplicate the tab: the copy starts with the record in its (copied) sessionStorage.
    const copy = await loadPage();
    render(<copy.Page />);
    await settle();
    expect(toastError).not.toHaveBeenCalled();

    // CONTROL: the original goes on, and when IT is reloaded, the notice comes, once.
    await answerNext();
    expect(stored()).toMatchObject({ action: 'resolve', unsent: 150 });
    pagesGone();
    const reloaded = await loadPage();
    render(<reloaded.Page />);
    await settle();
    expect(toastError).toHaveBeenCalledTimes(1);
    expect(String(toastError.mock.calls[0][0])).toContain('150 threads of the selection');
  });

  it('a copy whose threads page mounts AFTER the original run ended says nothing either (re-review 2)', async () => {
    const original = await loadPage();
    void original.startRun(range(1, 250));
    await flush();
    // Duplicated mid-run: the copy's sessionStorage holds the record as it was then.
    const copied = sessionStorage.getItem(KEY) ?? '';
    expect(copied).not.toBe('');
    await drain(); // the original's run ends (on another route of the original tab)

    // The copy's threads page mounts only now. (The test's tabs share one sessionStorage.)
    sessionStorage.setItem(KEY, copied);
    const copy = await loadPage();
    render(<copy.Page />);
    await settle();
    expect(toastError).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(KEY)).toBeNull(); // the copied record is removed

    // CONTROL: once the original tab is gone, the same copied record is said.
    sessionStorage.setItem(KEY, copied);
    pagesGone();
    const reloaded = await loadPage();
    render(<reloaded.Page />);
    await settle();
    expect(toastError).toHaveBeenCalledTimes(1);
    expect(String(toastError.mock.calls[0][0])).toContain('150 threads of the selection');
  });

  it('CONTROL: without BroadcastChannel the copy says the record, as before', async () => {
    vi.stubGlobal('BroadcastChannel', undefined);
    const original = await loadPage();
    void original.startRun(range(1, 250));
    await flush();
    const copy = await loadPage();
    render(<copy.Page />);
    await settle();
    expect(toastError).toHaveBeenCalledTimes(1);
    expect(String(toastError.mock.calls[0][0])).toContain('150 threads of the selection');
  });
});

/** A record left by a page load that is gone: nobody answers for it. */
const foreignRecord = () =>
  sessionStorage.setItem(
    KEY,
    JSON.stringify({ action: 'resolve', unsent: 50, load: 'an-earlier-load' })
  );
const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

describe('the async notice (review 5 re-review 2, Q2–Q4)', () => {
  it('Q2: an unmount during the wait still says it once, and the record is removed', async () => {
    foreignRecord();
    const page = await loadPage();
    const view = render(<page.Page />);
    await wait(100);
    view.unmount();
    await settle();
    expect(toastError).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it('Q2: two mounts at once say it once', async () => {
    foreignRecord();
    const page = await loadPage();
    render(<page.Page />);
    render(<page.Page />);
    await settle();
    expect(toastError).toHaveBeenCalledTimes(1);
  });

  it('Q3: each check closes its channel; a page load keeps ONE answering channel over its runs', async () => {
    const page = await loadPage();
    for (let mount = 0; mount < 5; mount += 1) {
      foreignRecord();
      const view = render(<page.Page />);
      await settle();
      view.unmount();
    }
    const open = () => opened.filter((channel) => !channel.closed).length;
    expect(open()).toBe(0);
    void page.startRun(range(1, 250));
    await flush();
    expect(open()).toBe(1); // the answering channel
    await drain();
    void page.startRun(range(1, 250));
    await flush();
    await drain();
    expect(open()).toBe(1); // still the same one: kept for the page load, never one per run
  });

  it('Q4: a run started during the wait keeps its own record', async () => {
    foreignRecord();
    const page = await loadPage();
    render(<page.Page />);
    await wait(100);
    void page.startRun(range(1, 250));
    await flush();
    await settle();
    expect(stored()).toMatchObject({ action: 'resolve', unsent: 150 });
    expect((stored() as { load?: string }).load).not.toBe('an-earlier-load');
  });
});
