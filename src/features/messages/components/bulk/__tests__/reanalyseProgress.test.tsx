/**
 * Bulk Reanalyse progress + time left (owner decision 2026-12-18): the estimate (console rate
 * first, then the pace the run shows), the panel's words, the poll (stops when done, on a server
 * without the route, after failures), the runner handing the queued ids over, and a reload of the
 * tab keeping the run. Invented data.
 */
import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReanalyseProgress } from '../../../services/bulk.service';

const progressCalls: number[][] = [];
let answers: Array<ReanalyseProgress | 'unsupported' | Error> = [];
const runAnswer = vi.fn<(url: string, body: unknown) => unknown>();
vi.mock('@/lib/api-client', () => ({
  apiClient: {
    post: (url: string, body: { ids: number[] }) => {
      if (url === '/api/messages/bulk/reanalyse-progress') {
        progressCalls.push(body.ids);
        const next = answers.length > 1 ? answers.shift() : answers[0];
        if (next instanceof Error) return Promise.reject(next);
        if (next === 'unsupported') {
          const error = Object.assign(new Error('Not found'), {
            isAxiosError: true,
            response: { status: 404 },
          });
          return Promise.reject(error);
        }
        return Promise.resolve({ data: { success: true, data: next } });
      }
      return Promise.resolve({ data: runAnswer(url, body) });
    },
  },
}));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const { estimateTimeLeft, formatTimeLeft, describeReanalyseProgress, OBSERVED_MIN_MS } =
  await import('../reanalyseEta');
const { normalizeReanalyseProgress, bulkService } = await import('../../../services/bulk.service');
const { useReanalyseProgress, REANALYSE_POLL_MS } = await import(
  '../../../hooks/useReanalyseProgress'
);
const { useReanalyseRunStore, REANALYSE_STORAGE_KEY } = await import(
  '../../../stores/reanalyseRunStore'
);
const track = (ids: number[]) => useReanalyseRunStore.getState().track(ids);
const { ReanalyseProgressPanel } = await import('../ReanalyseProgressPanel');
const { useBulkActionRunner } = await import('../../../hooks/useBulkActionRunner');

const progress = (over: Partial<ReanalyseProgress> = {}): ReanalyseProgress => ({
  total: 40,
  done: 0,
  pending: 40,
  gone: 0,
  ratePerMinute: 10,
  ...over,
});

beforeEach(() => {
  progressCalls.length = 0;
  answers = [];
  runAnswer.mockReset();
  sessionStorage.clear();
  useReanalyseRunStore.getState().dismiss();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('time left', () => {
  it('before any thread finished: the console rate, said as a floor ("at least")', () => {
    const left = estimateTimeLeft(progress(), []);
    expect(left).toEqual({ seconds: 240, basis: 'rate' });
    expect(formatTimeLeft(left)).toBe('at least 4 min');
  });

  it('once the run shows a pace, that pace — the queue is shared, so it can be slower', () => {
    // 5 done in 60 s = 1 every 12 s; 35 left → 420 s.
    const samples = [
      { at: 0, done: 0 },
      { at: 60_000, done: 5 },
    ];
    const left = estimateTimeLeft(progress({ done: 5, pending: 35 }), samples);
    expect(left).toEqual({ seconds: 420, basis: 'observed' });
    expect(formatTimeLeft(left)).toBe('about 7 min');
  });

  it('CONTROL: a pace over less than 30 s, or with nothing finished, is not trusted yet', () => {
    const short = [
      { at: 0, done: 0 },
      { at: OBSERVED_MIN_MS - 1, done: 5 },
    ];
    expect(estimateTimeLeft(progress({ done: 5, pending: 35 }), short).basis).toBe('rate');
    const still = [
      { at: 0, done: 0 },
      { at: 120_000, done: 0 },
    ];
    expect(estimateTimeLeft(progress(), still).basis).toBe('rate');
  });

  it('hours and minutes; under a minute; nothing left', () => {
    expect(formatTimeLeft({ seconds: 3 * 3600 + 20 * 60, basis: 'rate' })).toBe(
      'at least 3 h 20 min'
    );
    expect(formatTimeLeft({ seconds: 2 * 3600, basis: 'observed' })).toBe('about 2 h');
    expect(formatTimeLeft({ seconds: 20, basis: 'observed' })).toBe('under a minute');
    expect(formatTimeLeft({ seconds: 90, basis: 'observed' })).toBe('about 2 min');
  });

  it('from the console rate, a floor is always said as one: rounded down, never "under a minute"', () => {
    expect(formatTimeLeft({ seconds: 45, basis: 'rate' })).toBe('at least 45 s');
    expect(formatTimeLeft({ seconds: 168, basis: 'rate' })).toBe('at least 2 min');
    expect(formatTimeLeft({ seconds: 3 * 3600 + 20 * 60 + 59, basis: 'rate' })).toBe(
      'at least 3 h 20 min'
    );
    expect(describeReanalyseProgress(progress({ done: 37, pending: 3 }), [])).toBe(
      '37 of 40 done · at least 18 s left'
    );
    expect(estimateTimeLeft(progress({ done: 40, pending: 0 }), []).seconds).toBe(0);
  });

  it('the panel line: done of total and time left; merged threads named; the finished sentence', () => {
    expect(describeReanalyseProgress(progress({ done: 12, pending: 28 }), [])).toBe(
      '12 of 40 done · at least 2 min left'
    );
    expect(describeReanalyseProgress(progress({ done: 3, pending: 37, gone: 1 }), [])).toBe(
      '3 of 40 done (1 merged or deleted since) · at least 3 min left'
    );
    expect(describeReanalyseProgress(progress({ done: 40, pending: 0 }), [])).toBe(
      'Reanalyse finished: 40 threads.'
    );
  });
});

describe('the progress answer', () => {
  it('is read only in its exact shape — anything else is "unsupported", never guessed at', () => {
    expect(normalizeReanalyseProgress(progress())).toEqual(progress());
    expect(normalizeReanalyseProgress({ ...progress(), done: '3' })).toBeNull();
    expect(normalizeReanalyseProgress({ ...progress(), ratePerMinute: 0 })).toBeNull();
    expect(normalizeReanalyseProgress(null)).toBeNull();
  });

  it('a server without the route (404) is "unsupported", other errors are thrown', async () => {
    answers = ['unsupported'];
    await expect(bulkService.reanalyseProgress([1])).resolves.toBe('unsupported');
    answers = [new Error('boom')];
    await expect(bulkService.reanalyseProgress([1])).rejects.toThrow('boom');
  });
});

describe('useReanalyseProgress', () => {
  const flush = async () => {
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
  };

  it('nothing tracked: no check at all', async () => {
    renderHook(() => useReanalyseProgress());
    await flush();
    expect(progressCalls).toHaveLength(0);
  });

  it('checks at once, again every 10 s, and stops when nothing is pending', async () => {
    vi.useFakeTimers();
    answers = [
      progress({ total: 3, done: 0, pending: 3 }),
      progress({ total: 3, done: 2, pending: 1 }),
      progress({ total: 3, done: 3, pending: 0 }),
    ];
    const { result } = renderHook(() => useReanalyseProgress());
    act(() => track([1, 2, 3]));
    await flush();
    expect(progressCalls).toEqual([[1, 2, 3]]);
    expect(result.current.progress?.done).toBe(0);
    await act(async () => vi.advanceTimersByTimeAsync(REANALYSE_POLL_MS));
    await flush();
    expect(result.current.progress?.done).toBe(2);
    await act(async () => vi.advanceTimersByTimeAsync(REANALYSE_POLL_MS));
    await flush();
    expect(result.current.progress?.pending).toBe(0);
    const calls = progressCalls.length;
    await act(async () => vi.advanceTimersByTimeAsync(REANALYSE_POLL_MS * 3));
    expect(progressCalls).toHaveLength(calls);
    // Finished: a reload shows no stale panel.
    expect(sessionStorage.getItem(REANALYSE_STORAGE_KEY)).toBeNull();
  });

  it('a server without the route: the panel goes away and checking stops', async () => {
    answers = ['unsupported'];
    const { result } = renderHook(() => useReanalyseProgress());
    act(() => track([5]));
    await flush();
    expect(result.current.active).toBe(false);
    expect(progressCalls).toHaveLength(1);
  });

  it('three failed checks in a row: says so and stops', async () => {
    vi.useFakeTimers();
    answers = [new Error('down')];
    const { result } = renderHook(() => useReanalyseProgress());
    act(() => track([5]));
    await flush();
    await act(async () => vi.advanceTimersByTimeAsync(REANALYSE_POLL_MS));
    await flush();
    await act(async () => vi.advanceTimersByTimeAsync(REANALYSE_POLL_MS));
    await flush();
    expect(result.current.failed).toBe(true);
    const calls = progressCalls.length;
    await act(async () => vi.advanceTimersByTimeAsync(REANALYSE_POLL_MS * 3));
    expect(progressCalls).toHaveLength(calls);
  });

  it('a second run while the first runs joins it; a run after a finished one replaces it', async () => {
    answers = [progress({ total: 2, done: 0, pending: 2 })];
    renderHook(() => useReanalyseProgress());
    act(() => track([1, 2]));
    await flush();
    act(() => track([2, 3]));
    await flush();
    expect(progressCalls.at(-1)).toEqual([1, 2, 3]);

    answers = [progress({ total: 3, done: 3, pending: 0 })];
    act(() => track([9]));
    await flush();
    // The finished state was not read yet when [9] came: joined. Now it is finished …
    answers = [progress({ total: 1, done: 0, pending: 1 })];
    act(() => track([10]));
    await flush();
    // … so the next run starts fresh.
    expect(progressCalls.at(-1)).toEqual([10]);
  });

  it('a reload of the tab keeps tracking the run', async () => {
    sessionStorage.setItem(
      REANALYSE_STORAGE_KEY,
      JSON.stringify({ ids: [7, 8], startedAt: 1, org: null, user: null })
    );
    useReanalyseRunStore.getState().reloadForTests();
    answers = [progress({ total: 2, done: 1, pending: 1 })];
    const { result } = renderHook(() => useReanalyseProgress());
    await flush();
    expect(result.current.active).toBe(true);
    expect(progressCalls).toEqual([[7, 8]]);
  });

  it('Hide stops checking and forgets the run', async () => {
    vi.useFakeTimers();
    answers = [progress()];
    const { result } = renderHook(() => useReanalyseProgress());
    act(() => track([1]));
    await flush();
    act(() => result.current.dismiss());
    const calls = progressCalls.length;
    await act(async () => vi.advanceTimersByTimeAsync(REANALYSE_POLL_MS * 3));
    expect(progressCalls).toHaveLength(calls);
    expect(result.current.active).toBe(false);
    expect(sessionStorage.getItem(REANALYSE_STORAGE_KEY)).toBeNull();
  });
});

describe('ReanalyseProgressPanel', () => {
  const state = (over: Partial<Parameters<typeof ReanalyseProgressPanel>[0]['state']> = {}) => ({
    progress: progress({ done: 12, pending: 28 }),
    samples: [],
    failed: false,
    active: true,
    dismiss: vi.fn(),
    ...over,
  });

  it('shows the bar and "12 of 40 done · … left"', () => {
    render(<ReanalyseProgressPanel state={state()} />);
    expect(screen.getByText('Reanalysing threads')).toBeInTheDocument();
    expect(screen.getByText('12 of 40 done · at least 2 min left')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Reanalyse progress' })).toBeInTheDocument();
  });

  it('says finished, and says when it cannot check', () => {
    render(
      <ReanalyseProgressPanel state={state({ progress: progress({ done: 40, pending: 0 }) })} />
    );
    expect(screen.getByText('Reanalyse finished')).toBeInTheDocument();
    cleanup();
    render(<ReanalyseProgressPanel state={state({ failed: true })} />);
    expect(screen.getByText(/could not be checked/)).toBeInTheDocument();
  });

  it('only the progress line is a live region; the Hide button is outside it', () => {
    render(<ReanalyseProgressPanel state={state()} />);
    const live = screen.getByRole('status');
    expect(live).toHaveTextContent('12 of 40 done · at least 2 min left');
    expect(live).toHaveAttribute('aria-live', 'polite');
    expect(live).not.toContainElement(
      screen.getByRole('button', { name: 'Hide Reanalyse progress' })
    );
    expect(screen.getByTestId('reanalyse-progress')).not.toHaveAttribute('aria-live');
  });

  it('Hide calls dismiss; nothing is shown while nothing is tracked', () => {
    const shown = state();
    render(<ReanalyseProgressPanel state={shown} />);
    act(() => screen.getByRole('button', { name: 'Hide Reanalyse progress' }).click());
    expect(shown.dismiss).toHaveBeenCalled();
    cleanup();
    render(<ReanalyseProgressPanel state={state({ active: false })} />);
    expect(screen.queryByTestId('reanalyse-progress')).toBeNull();
  });
});

describe('the bulk runner hands the queued ids to the progress panel', () => {
  const runWith = async (action: 'reanalyse' | 'resolve', applied: number[]) => {
    runAnswer.mockReturnValue({
      success: true,
      data: { action, applied, refused: [{ id: 99, reason: 'in_flight' }], failed: [] },
    });
    const { result } = renderHook(() =>
      useBulkActionRunner({
        bulkAction: action,
        setBulkAction: vi.fn(),
        setBulkRunning: vi.fn(),
        kanbanRef: { current: null },
        bulkSelection: {
          selectedIds: [...applied, 99],
          clear: vi.fn(),
          deselectMany: vi.fn(),
        } as never,
        bumpKanban: vi.fn(),
        fetchMessages: vi.fn(() => Promise.resolve()) as never,
        messagesPagination: { page: 1 } as never,
        orgCode: null,
      })
    );
    await act(() => result.current({}));
    return useReanalyseRunStore.getState().run;
  };

  it('a Reanalyse follows the APPLIED ids only (not the refused one)', async () => {
    expect((await runWith('reanalyse', [1, 2]))?.ids).toEqual([1, 2]);
  });

  it('CONTROL: another action, or a Reanalyse that queued nothing, follows nothing', async () => {
    expect(await runWith('resolve', [1, 2])).toBeNull();
    expect(await runWith('reanalyse', [])).toBeNull();
  });
});
