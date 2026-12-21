/**
 * The bulk Reanalyse panel survives a reload of the SAME tab (owner decision 2026-12-18): the run's
 * ids, start and pace are kept in sessionStorage and read again when the page loads, and removed
 * when the run ends or is hidden. A reload here is the real thing as far as the app can tell: the
 * page is unmounted, the modules are loaded again (the store reads sessionStorage at load), and
 * the page is mounted again. Invented data.
 */
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReanalyseProgress } from '../../../services/bulk.service';

const progressCalls: number[][] = [];
let answers: ReanalyseProgress[] = [];
vi.mock('@/lib/api-client', () => ({
  apiClient: {
    post: (_url: string, body: { ids: number[] }) => {
      progressCalls.push(body.ids);
      const next = answers.length > 1 ? answers.shift() : answers[0];
      return Promise.resolve({ data: { success: true, data: next } });
    },
  },
}));

const KEY = 'odly.reanalyseRun';
/** Whose run a stored record is: nobody is signed in in these tests (reanalyseRunScope.test.ts). */
const MINE = { org: null, user: null };
const START = Date.UTC(2026, 11, 18, 9, 0, 0);

/** Load the page's modules as a fresh page load does, and the page that shows the panel. */
const loadPage = async () => {
  vi.resetModules();
  const storeModule = await import('../../../stores/reanalyseRunStore');
  const { useReanalyseProgress, REANALYSE_POLL_MS } = await import(
    '../../../hooks/useReanalyseProgress'
  );
  const { ReanalyseProgressPanel } = await import('../ReanalyseProgressPanel');
  const Page = () => <ReanalyseProgressPanel state={useReanalyseProgress()} />;
  return { ...storeModule, Page, REANALYSE_POLL_MS };
};

const flush = async () => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
};

const progress = (over: Partial<ReanalyseProgress>): ReanalyseProgress => ({
  total: 40,
  done: 0,
  pending: 40,
  gone: 0,
  ratePerMinute: 10,
  ...over,
});

const range = (from: number, count: number) =>
  Array.from({ length: count }, (_, offset) => from + offset);

const panelText = () => screen.queryByTestId('reanalyse-progress')?.textContent ?? null;

beforeEach(() => {
  progressCalls.length = 0;
  answers = [];
  sessionStorage.clear();
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  });
  vi.setSystemTime(START);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('a reload of the tab', () => {
  it('keeps following the run: the same ids, and the pace it had shown (time left stays "about")', async () => {
    const first = await loadPage();
    const view = render(<first.Page />);
    answers = [
      progress({ done: 0, pending: 40 }),
      progress({ done: 4, pending: 36 }),
      progress({ done: 8, pending: 32 }),
      progress({ done: 12, pending: 28 }),
    ];
    act(() => first.useReanalyseRunStore.getState().track(range(1, 40)));
    await flush();
    for (let check = 0; check < 3; check += 1) {
      await act(async () => vi.advanceTimersByTimeAsync(first.REANALYSE_POLL_MS));
      await flush();
    }
    // 12 done in 30 s: the run's own pace, said as "about".
    expect(panelText()).toContain('12 of 40 done · about 2 min left');

    // The agent reloads the page.
    view.unmount();
    vi.setSystemTime(START + 45_000);
    progressCalls.length = 0;
    answers = [progress({ done: 15, pending: 25 })];
    const second = await loadPage();
    render(<second.Page />);
    await flush();

    expect(progressCalls).toEqual([range(1, 40)]);
    // 15 done in 45 s since the FIRST check before the reload: still the observed pace. Without
    // the stored checks the pace starts again and the line falls back to the rate ("at least 2 min").
    expect(panelText()).toContain('15 of 40 done · about 2 min left');
    expect(second.useReanalyseRunStore.getState().run?.startedAt).toBe(START);
  });

  it('a run that finished while the page was closed: the first check says finished, and the record is removed', async () => {
    const first = await loadPage();
    const view = render(<first.Page />);
    answers = [progress({ total: 3, done: 0, pending: 3 })];
    act(() => first.useReanalyseRunStore.getState().track([1, 2, 3]));
    await flush();
    view.unmount();
    expect(sessionStorage.getItem(KEY)).not.toBeNull();

    vi.setSystemTime(START + 60 * 60_000);
    progressCalls.length = 0;
    answers = [progress({ total: 3, done: 3, pending: 0 })];
    const second = await loadPage();
    render(<second.Page />);
    await flush();
    expect(panelText()).toContain('Reanalyse finished: 3 threads.');
    expect(sessionStorage.getItem(KEY)).toBeNull();
    await act(async () => vi.advanceTimersByTimeAsync(second.REANALYSE_POLL_MS * 3));
    expect(progressCalls).toHaveLength(1);
  });

  it('Hide, then a reload: no panel and no check', async () => {
    const first = await loadPage();
    const view = render(<first.Page />);
    answers = [progress({})];
    act(() => first.useReanalyseRunStore.getState().track([1]));
    await flush();
    act(() => first.useReanalyseRunStore.getState().dismiss());
    view.unmount();
    progressCalls.length = 0;
    const second = await loadPage();
    render(<second.Page />);
    await flush();
    expect(panelText()).toBeNull();
    expect(progressCalls).toHaveLength(0);
  });

  it('follows at most 5,000 threads after a reload too (the latest ones)', async () => {
    sessionStorage.setItem(KEY, JSON.stringify({ ids: range(1, 6000), startedAt: START, ...MINE }));
    const page = await loadPage();
    expect(page.useReanalyseRunStore.getState().run?.ids).toEqual(range(1001, 5000));
  });
});

describe('a stored value this build cannot read is dropped, never guessed at', () => {
  const unreadable: Array<[string, string]> = [
    ['not JSON', '{"ids": [1, 2'],
    ['null', 'null'],
    ['a list', '[1, 2, 3]'],
    ['a number', '42'],
    ['ids not a list', JSON.stringify({ ids: '1,2', startedAt: START })],
    ['no start', JSON.stringify({ ids: [1, 2] })],
    ['start not a time', JSON.stringify({ ids: [1, 2], startedAt: 'yesterday' })],
    ['start zero', JSON.stringify({ ids: [1, 2], startedAt: 0 })],
    ['no usable id', JSON.stringify({ ids: [-1, 0, 1.5, 'x', null], startedAt: START })],
  ];

  it.each(unreadable)(
    '%s: no panel, no check, no crash, and the value is removed',
    async (_name, raw) => {
      sessionStorage.setItem(KEY, raw);
      const page = await loadPage();
      render(<page.Page />);
      await flush();
      expect(page.useReanalyseRunStore.getState().run).toBeNull();
      expect(panelText()).toBeNull();
      expect(progressCalls).toHaveLength(0);
      expect(sessionStorage.getItem(KEY)).toBeNull();
    }
  );

  it('CONTROL: a record without checks ({ ids, startedAt } and whose) is followed; its pace starts again', async () => {
    sessionStorage.setItem(KEY, JSON.stringify({ ids: [7, 8, 8, -3], startedAt: START, ...MINE }));
    answers = [progress({ total: 2, done: 1, pending: 1 })];
    const page = await loadPage();
    render(<page.Page />);
    await flush();
    expect(progressCalls).toEqual([[7, 8]]);
    expect(page.useReanalyseRunStore.getState().run?.samples).toEqual([{ at: START, done: 1 }]);
  });

  it('a bad stored check: the run is kept, its pace starts again', async () => {
    sessionStorage.setItem(
      KEY,
      JSON.stringify({
        ids: [7],
        startedAt: START,
        samples: [{ at: START, done: 1 }, { at: 'x' }],
        ...MINE,
      })
    );
    const page = await loadPage();
    expect(page.useReanalyseRunStore.getState().run).toEqual({
      ids: [7],
      startedAt: START,
      samples: [],
    });
  });
});

describe('storage that is blocked or full', () => {
  it('blocked at load: no crash, nothing restored, and a run still shows in memory', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    const page = await loadPage();
    expect(page.useReanalyseRunStore.getState().run).toBeNull();
    answers = [progress({ total: 2, done: 0, pending: 2 })];
    render(<page.Page />);
    act(() => page.useReanalyseRunStore.getState().track([1, 2]));
    await flush();
    expect(panelText()).toContain('0 of 2 done');
    act(() => page.useReanalyseRunStore.getState().dismiss());
    expect(panelText()).toBeNull();
  });

  it('full on a later write: the panel goes on in memory, and the OLDER record is not left to come back with a wrong total', async () => {
    const page = await loadPage();
    act(() => page.useReanalyseRunStore.getState().track([1]));
    expect((JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as { ids: number[] }).ids).toEqual([
      1,
    ]);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    act(() => page.useReanalyseRunStore.getState().track([2, 3]));
    expect(page.useReanalyseRunStore.getState().run?.ids).toEqual([1, 2, 3]);
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });
});
