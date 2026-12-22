/**
 * A search the backend's request time limit cut (`search.deadline`) says "may be incomplete",
 * and "Load all results" asks the SAME search again with `fullSearch: true`. A backend that never
 * sends the field changes nothing.
 */
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SearchReadingNotice } from '@/components/shared/SearchReadingNotice';
import { apiClient } from '@/lib/api-client';
import { messageService, type SearchReading } from '@/services/message.service';
import { normalizeSearchReading, readThreadsBody } from '@/services/message/threadsReading';
import type { RawThreadsBody } from '@/services/message/message.types';
import { resetThreadsSearchSupport } from '@/services/threadsQuery';
import { useMessagesStore } from '@/features/messages/stores/messagesStore';
import { useMessagesData } from '../useMessagesData';

vi.mock('@/hooks/useDepartmentContextKey', () => ({ useDepartmentContextKey: () => '' }));

type Response = Awaited<ReturnType<typeof messageService.getThreads>>;
const answer = (search: SearchReading | null) =>
  ({
    success: true,
    data: [],
    pagination: { page: 1, limit: 50, total: 0, totalPages: 0, hasMore: false },
    scope: null,
    search,
  }) as unknown as Response;
const reading = (deadline?: boolean): SearchReading => ({
  terms: ['refund'],
  asPhrase: false,
  cutShort: [],
  timedOut: false,
  rankedWithin: null,
  ...(deadline === undefined ? {} : { deadline }),
});
const INCOMPLETE = /^This search stopped at its time limit, so the result may be incomplete\./;
/** The old first sentence: wrong for a details-only cut (all rows there, the count exact). */
const OVERCLAIM = /threads or counts may be missing/;

beforeEach(() => {
  resetThreadsSearchSupport();
  useMessagesStore.getState().clearCache();
  useMessagesStore.setState((state) => ({
    filters: { ...state.filters, search: 'refund' },
  }));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useMessagesStore.setState((state) => ({
    filters: { ...state.filters, search: '' },
  }));
});

describe('search deadline notice', () => {
  it('shows the notice and the button only when the reading says deadline', () => {
    const onLoadAll = vi.fn();
    render(<SearchReadingNotice reading={reading(true)} onLoadAll={onLoadAll} />);
    expect(screen.getByText(INCOMPLETE)).toBeTruthy();
    expect(screen.getByRole('status', { name: 'The result may be incomplete' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Load all results' }));
    expect(onLoadAll).toHaveBeenCalledTimes(1);
  });

  it('says nothing without the field (an older backend) or with deadline false', () => {
    const { rerender } = render(<SearchReadingNotice reading={reading()} onLoadAll={vi.fn()} />);
    expect(screen.queryByText(INCOMPLETE)).toBeNull();
    rerender(<SearchReadingNotice reading={reading(false)} onLoadAll={vi.fn()} />);
    expect(screen.queryByText(INCOMPLETE)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Load all results' })).toBeNull();
  });

  it('keeps the other notices beside it', () => {
    render(
      <SearchReadingNotice
        reading={{ ...reading(true), cutShort: ['efun'], rankedWithin: 500 }}
        onLoadAll={vi.fn()}
      />
    );
    expect(screen.getByText(INCOMPLETE)).toBeTruthy();
    expect(screen.getByText(/Results may be incomplete: searching inside words/)).toBeTruthy();
    expect(screen.getByText(/Many threads match/)).toBeTruthy();
  });

  it('reads search.deadline from the wire, and false when absent', () => {
    expect(normalizeSearchReading({ terms: [], asPhrase: false, deadline: true })?.deadline).toBe(
      true
    );
    expect(normalizeSearchReading({ terms: [], asPhrase: false })?.deadline).toBe(false);
  });
});

describe('Load all results', () => {
  it('a read that opts in to the time limit sends fullSearch only when asked', async () => {
    const post = vi
      .spyOn(apiClient, 'post')
      .mockResolvedValue({ data: { success: true, data: [], pagination: { total: 0 } } });
    await messageService.getThreads({ search: 'refund' }, 1, 50, undefined, 'time', {
      allowDeadline: true,
    });
    await messageService.getThreads({ search: 'refund' }, 1, 50, undefined, 'time', {
      allowDeadline: true,
      fullSearch: true,
    });
    const bodies = post.mock.calls.map((call) => call[1] as Record<string, unknown>);
    expect(bodies[0]).not.toHaveProperty('fullSearch');
    expect(bodies[1]).toMatchObject({ search: 'refund', fullSearch: true });
  });

  it('by default (any caller but the thread list) a typed search sends fullSearch', async () => {
    const post = vi
      .spyOn(apiClient, 'post')
      .mockResolvedValue({ data: { success: true, data: [], pagination: { total: 0 } } });
    await messageService.getThreads({ search: 'refund' });
    await messageService.getThreads({ search: '  ' });
    await messageService.getThreads({ lifecycle: 'open' });
    const bodies = post.mock.calls.map((call) => call[1] as Record<string, unknown>);
    expect(bodies[0]).toMatchObject({ search: 'refund', fullSearch: true });
    // CONTROL: no typed search (blank, or none) has no time limit: sent as before, no key.
    expect(bodies[1]).not.toHaveProperty('fullSearch');
    expect(bodies[2]).not.toHaveProperty('fullSearch');
  });

  it('the thread list sends no fullSearch on the wire until "Load all results"', async () => {
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue({
      data: {
        success: true,
        data: [],
        pagination: { page: 1, limit: 50, total: 0, totalPages: 0, hasMore: false },
        scope: null,
        search: { terms: ['refund'], asPhrase: false, deadline: true },
      },
    });
    const { result } = renderHook(() => useMessagesData({ urlSyncedRef: { current: true } }));
    await waitFor(() => expect(result.current.searchReading?.deadline).toBe(true));
    const firstBodies = post.mock.calls.map((call) => call[1] as Record<string, unknown>);
    expect(firstBodies.length).toBeGreaterThan(0);
    for (const body of firstBodies) {
      expect(body).toMatchObject({ search: 'refund' });
      expect(body).not.toHaveProperty('fullSearch');
    }
    await act(() => result.current.loadAllResults());
    const last = post.mock.calls[post.mock.calls.length - 1][1] as Record<string, unknown>;
    expect(last).toMatchObject({ search: 'refund', fullSearch: true });
  });

  it('re-runs the same search with fullSearch, and the notice goes when the full answer lands', async () => {
    const calls = vi
      .spyOn(messageService, 'getThreads')
      .mockImplementation((_filters, _page, _limit, _order, _by, options) =>
        Promise.resolve(answer(reading(options?.fullSearch === true ? undefined : true)))
      );
    const { result } = renderHook(() => useMessagesData({ urlSyncedRef: { current: true } }));
    await waitFor(() => expect(result.current.searchReading?.deadline).toBe(true));
    const first = calls.mock.calls[0];

    await act(() => result.current.loadAllResults());

    const last = calls.mock.calls[calls.mock.calls.length - 1];
    expect(last[5]?.fullSearch).toBe(true);
    // The SAME question: filters, page, limit and sort are unchanged. (`scope` is the separate
    // count ask, made once per lens, so it is not part of the question.)
    const question = (call: typeof first) => {
      const { scope: _scope, ...filters } = call[0] ?? {};
      return [filters, ...call.slice(1, 5)];
    };
    expect(question(last)).toEqual(question(first));
    expect(last[0]).toMatchObject({ search: 'refund' });
    expect(first[5]?.fullSearch).toBe(false);
    await waitFor(() => expect(result.current.searchReading?.deadline).not.toBe(true));
  });

  it('keeps fullSearch for later reads of the same search, and drops it for a new one', async () => {
    const calls = vi
      .spyOn(messageService, 'getThreads')
      .mockImplementation((_filters, _page, _limit, _order, _by, options) =>
        Promise.resolve(answer(reading(options?.fullSearch === true ? undefined : true)))
      );
    const { result } = renderHook(() => useMessagesData({ urlSyncedRef: { current: true } }));
    await waitFor(() => expect(result.current.searchReading?.deadline).toBe(true));
    await act(() => result.current.loadAllResults());
    await waitFor(() => expect(result.current.searchReading?.deadline).not.toBe(true));

    // A refresh (forced re-read) of the same search: still without the limit.
    await act(() => result.current.handleRefresh());
    const refresh = calls.mock.calls[calls.mock.calls.length - 1];
    expect(refresh[0]).toMatchObject({ search: 'refund' });
    expect(refresh[5]?.fullSearch).toBe(true);
    expect(result.current.searchReading?.deadline).not.toBe(true);

    // Another search is another question: the limit applies again.
    act(() => {
      useMessagesStore.setState((state) => ({ filters: { ...state.filters, search: 'invoice' } }));
    });
    await act(() => result.current.fetchMessages(1, true));
    const other = calls.mock.calls[calls.mock.calls.length - 1];
    expect(other[0]).toMatchObject({ search: 'invoice' });
    expect(other[5]?.fullSearch).toBe(false);
  });

  it('asks again for a cut page in the cache after Load all, instead of replaying it', async () => {
    const calls = vi
      .spyOn(messageService, 'getThreads')
      .mockImplementation((_filters, _page, _limit, _order, _by, options) =>
        Promise.resolve(answer(reading(options?.fullSearch === true ? undefined : true)))
      );
    const { result } = renderHook(() => useMessagesData({ urlSyncedRef: { current: true } }));
    await waitFor(() => expect(result.current.searchReading?.deadline).toBe(true));
    await act(() => result.current.handlePageChange(2));
    await act(() => result.current.handlePageChange(1));
    await act(() => result.current.loadAllResults());
    const before = calls.mock.calls.length;

    // Page 2 was cached cut before Load all: it is read again, without the limit.
    await act(() => result.current.handlePageChange(2));
    expect(calls.mock.calls.length).toBe(before + 1);
    const page2 = calls.mock.calls[calls.mock.calls.length - 1];
    expect(page2[1]).toBe(2);
    expect(page2[5]?.fullSearch).toBe(true);
    expect(result.current.searchReading?.deadline).not.toBe(true);
  });

  it('forgets Load all once another search is read, also when coming back', async () => {
    const calls = vi
      .spyOn(messageService, 'getThreads')
      .mockImplementation(() => Promise.resolve(answer(reading(true))));
    const { result } = renderHook(() => useMessagesData({ urlSyncedRef: { current: true } }));
    await waitFor(() => expect(result.current.searchReading?.deadline).toBe(true));
    await act(() => result.current.loadAllResults());
    const setSearch = (search: string) =>
      act(() => {
        useMessagesStore.setState((state) => ({ filters: { ...state.filters, search } }));
      });
    setSearch('invoice');
    await act(() => result.current.fetchMessages(1, true));
    setSearch('refund');
    await act(() => result.current.fetchMessages(1, true));
    const back = calls.mock.calls[calls.mock.calls.length - 1];
    expect(back[0]).toMatchObject({ search: 'refund' });
    expect(back[5]?.fullSearch).toBe(false);
  });

  it('sends fullSearch=1 on the GET fallback of an older backend', async () => {
    const notFound = Object.assign(new Error('Not Found'), { status: 404 });
    vi.spyOn(apiClient, 'post').mockRejectedValue(notFound);
    const get = vi
      .spyOn(apiClient, 'get')
      .mockResolvedValue({ data: { success: true, data: [], pagination: { total: 0 } } });
    await messageService.getThreads({ search: 'refund' }, 1, 50, undefined, 'time', {
      allowDeadline: true,
      fullSearch: true,
    });
    await messageService.getThreads({ search: 'refund' }, 1, 50, undefined, 'time', {
      allowDeadline: true,
    });
    const urls = get.mock.calls.map((call) => String(call[0]));
    expect(urls[0]).toContain('fullSearch=1');
    expect(urls[1]).not.toContain('fullSearch');
  });

  it('frees the button when the read ends, even if the answer is cut again', async () => {
    let finish: () => void = () => undefined;
    const onLoadAll = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        })
    );
    render(<SearchReadingNotice reading={reading(true)} onLoadAll={onLoadAll} />);
    // The same element throughout: while loading, its name is the spinner's.
    const element = screen.getByRole('button', { name: 'Load all results' });
    const button = () => element;
    fireEvent.click(button());
    await waitFor(() => expect(button().getAttribute('aria-disabled')).toBe('true'));
    await act(async () => {
      finish();
      await Promise.resolve();
    });
    await waitFor(() => expect(button().getAttribute('aria-disabled')).not.toBe('true'));
  });

  it('keeps fullSearch for a full answer served from the cache, so its refresh stays whole', async () => {
    const calls = vi
      .spyOn(messageService, 'getThreads')
      .mockImplementation((_filters, _page, _limit, _order, _by, options) =>
        Promise.resolve(answer(reading(options?.fullSearch === true ? undefined : true)))
      );
    const { result } = renderHook(() => useMessagesData({ urlSyncedRef: { current: true } }));
    await waitFor(() => expect(result.current.searchReading?.deadline).toBe(true));
    await act(() => result.current.loadAllResults());
    const setSearch = (search: string) =>
      act(() => {
        useMessagesStore.setState((state) => ({ filters: { ...state.filters, search } }));
      });
    setSearch('invoice');
    await act(() => result.current.fetchMessages(1, true));
    setSearch('refund');
    const before = calls.mock.calls.length;
    await act(() => result.current.fetchMessages(1));
    // Served from the cache: the full answer, no request.
    expect(calls.mock.calls.length).toBe(before);
    expect(result.current.searchReading?.deadline).not.toBe(true);
    await act(() => result.current.handleRefresh());
    const refresh = calls.mock.calls[calls.mock.calls.length - 1];
    expect(refresh[0]).toMatchObject({ search: 'refund' });
    expect(refresh[5]?.fullSearch).toBe(true);
    expect(result.current.searchReading?.deadline).not.toBe(true);
  });

  it('keeps fullSearch for a cached full answer after the page was left and opened again', async () => {
    const calls = vi
      .spyOn(messageService, 'getThreads')
      .mockImplementation((_filters, _page, _limit, _order, _by, options) =>
        Promise.resolve(answer(reading(options?.fullSearch === true ? undefined : true)))
      );
    const first = renderHook(() => useMessagesData({ urlSyncedRef: { current: true } }));
    await waitFor(() => expect(first.result.current.searchReading?.deadline).toBe(true));
    await act(() => first.result.current.loadAllResults());
    first.unmount();

    const { result } = renderHook(() => useMessagesData({ urlSyncedRef: { current: true } }));
    await waitFor(() => expect(result.current.searchReading?.deadline).not.toBe(true));
    await act(() => result.current.handleRefresh());
    const refresh = calls.mock.calls[calls.mock.calls.length - 1];
    expect(refresh[5]?.fullSearch).toBe(true);
    expect(result.current.searchReading?.deadline).not.toBe(true);
  });

  it('forgets Load all when another search is served from the cache', async () => {
    // Only "refund" is cut; "invoice" comes back whole and is cached.
    const calls = vi
      .spyOn(messageService, 'getThreads')
      .mockImplementation((filters, _page, _limit, _order, _by, options) =>
        Promise.resolve(
          answer(reading(filters?.search === 'refund' && options?.fullSearch !== true))
        )
      );
    const { result } = renderHook(() => useMessagesData({ urlSyncedRef: { current: true } }));
    await waitFor(() => expect(result.current.searchReading?.deadline).toBe(true));
    const setSearch = (search: string) =>
      act(() => {
        useMessagesStore.setState((state) => ({ filters: { ...state.filters, search } }));
      });
    setSearch('invoice');
    await act(() => result.current.fetchMessages(1, true));
    setSearch('refund');
    await act(() => result.current.loadAllResults());
    setSearch('invoice');
    const before = calls.mock.calls.length;
    await act(() => result.current.fetchMessages(1));
    expect(calls.mock.calls.length).toBe(before); // served from the cache
    // Without its cached full page, going back reads "refund" from the server: the limit again.
    act(() => useMessagesStore.getState().clearCache());
    setSearch('refund');
    await act(() => result.current.fetchMessages(1, true));
    const back = calls.mock.calls[calls.mock.calls.length - 1];
    expect(back[0]).toMatchObject({ search: 'refund' });
    expect(back[5]?.fullSearch).toBe(false);
  });

  it('a page cached again without the full flag is no longer a full answer', () => {
    const store = useMessagesStore.getState();
    const pagination = { page: 1, limit: 50, total: 0, totalPages: 0, hasMore: false };
    store.setMessages([], pagination, null, 'key', reading(), true);
    expect(useMessagesStore.getState().getCached('key')?.fullSearch).toBe(true);
    useMessagesStore.getState().setMessages([], pagination, null, 'key', reading());
    expect(useMessagesStore.getState().getCached('key')?.fullSearch).toBe(false);
  });
});

describe('row details the time limit left unread (search.detailsMissing)', () => {
  const NOT_LOADED = /Some details of the threads shown were not loaded/;

  it('reads the known details, drops the rest, and counts the answer as cut', () => {
    const read = normalizeSearchReading({
      terms: ['refund'],
      asPhrase: false,
      detailsMissing: ['labels', 'bogus', 7, 'assignees'],
    });
    expect(read?.detailsMissing).toEqual(['assignees', 'labels']);
    // Even without `deadline` on the wire: a detail left unread is a cut (cache never replays).
    expect(read?.deadline).toBe(true);
  });

  it('a backend without the field (or an empty one): no detailsMissing, the reading as before', () => {
    for (const raw of [
      { terms: ['refund'], asPhrase: false, deadline: true },
      { terms: ['refund'], asPhrase: false, deadline: true, detailsMissing: [] },
    ]) {
      const read = normalizeSearchReading(raw);
      expect(read).not.toHaveProperty('detailsMissing');
      expect(read?.deadline).toBe(true);
    }
    expect(normalizeSearchReading({ terms: ['refund'], asPhrase: false })).not.toHaveProperty(
      'detailsMissing'
    );
  });

  it('marks every row of the answer, except a spam-log card (read with the page)', () => {
    const body = {
      success: true,
      data: [{ threadId: 'conv_1' }, { threadId: 'spamlog_4' }],
      pagination: { page: 1, limit: 50, total: 2, totalPages: 1, hasMore: false },
      search: { terms: ['refund'], asPhrase: false, deadline: true, detailsMissing: ['tickets'] },
    } as unknown as RawThreadsBody;
    const [conv, spamLog] = readThreadsBody(body, true).data;
    expect(conv.detailsMissing).toEqual(['tickets']);
    expect(spamLog).not.toHaveProperty('detailsMissing');
    // A backend without the field: no row is marked.
    const whole = readThreadsBody({ ...body, search: { terms: [], asPhrase: false } }, true).data;
    expect(whole.every((thread) => !('detailsMissing' in thread))).toBe(true);
  });

  it('the notice names them in plain words and keeps Load all results', () => {
    const onLoadAll = vi.fn();
    render(
      <SearchReadingNotice
        reading={{
          ...reading(true),
          detailsMissing: ['assignees', 'tickets', 'labels', 'content'],
        }}
        onLoadAll={onLoadAll}
      />
    );
    expect(
      screen.getByText(/not loaded: assignee, ticket, labels and preview\. Where they look empty/)
    ).toBeTruthy();
    expect(screen.getByText(INCOMPLETE)).toBeTruthy();
    // A details-only cut: every row is there and the count is exact — never claim otherwise.
    expect(screen.queryByText(OVERCLAIM)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Load all results' }));
    expect(onLoadAll).toHaveBeenCalledTimes(1);
  });

  it('CONTROL: a cut answer without detailsMissing says only the first sentence', () => {
    render(<SearchReadingNotice reading={reading(true)} onLoadAll={vi.fn()} />);
    expect(screen.getByText(INCOMPLETE)).toBeTruthy();
    expect(screen.queryByText(NOT_LOADED)).toBeNull();
    expect(screen.queryByText(OVERCLAIM)).toBeNull();
  });

  it('a cached page whose details were not read is asked again, never replayed as whole', async () => {
    const wire = (missing: boolean) => ({
      data: {
        success: true,
        data: [{ threadId: 'conv_1', latestMessage: { id: 1 } }],
        pagination: { page: 1, limit: 50, total: 60, totalPages: 2, hasMore: true },
        scope: null,
        // No `deadline` on the wire: detailsMissing alone must keep the page out of the cache.
        search: {
          terms: ['refund'],
          asPhrase: false,
          ...(missing ? { detailsMissing: ['labels'] } : {}),
        },
      },
    });
    let missing = true;
    const post = vi
      .spyOn(apiClient, 'post')
      .mockImplementation(() => Promise.resolve(wire(missing)));
    const { result } = renderHook(() => useMessagesData({ urlSyncedRef: { current: true } }));
    await waitFor(() => expect(result.current.searchReading?.detailsMissing).toEqual(['labels']));
    expect(result.current.threads[0]?.detailsMissing).toEqual(['labels']);
    await act(() => result.current.handlePageChange(2));
    const before = post.mock.calls.length;
    await act(() => result.current.handlePageChange(1));
    expect(post.mock.calls.length).toBe(before + 1);

    // Control: a whole page IS replayed from the cache.
    missing = false;
    await act(() => result.current.handlePageChange(2));
    await act(() => result.current.handlePageChange(1));
    const whole = post.mock.calls.length;
    await act(() => result.current.handlePageChange(2));
    await act(() => result.current.handlePageChange(1));
    expect(post.mock.calls.length).toBe(whole);
    expect(result.current.threads[0]).not.toHaveProperty('detailsMissing');
  });
});

/**
 * The request time limit cut the PAGE itself: no rows, `timedOut`, and `search.deadline` (BE
 * threadListBounds + searchRequestDeadline). The timed-out notice offers "Load all results" —
 * without it the limit left a dead end. A list stopped by the older per-read limits (no
 * `deadline`: the limit off, or a full search) keeps the plain notice and no button.
 */
describe('a page the time limit cut empty', () => {
  const STOPPED = /^This search stopped at its time limit before any thread loaded\./;
  const OLD_TIMEOUT = /^This search took too long and was stopped, so no threads are shown\./;
  const timedOutAnswer = (deadline: boolean) =>
    ({
      ...answer({ ...reading(deadline ? true : undefined), timedOut: true }),
      timedOut: true,
    }) as unknown as Response;
  const fullAnswer = () =>
    ({
      ...answer(reading()),
      data: [{ threadId: 't1' }],
      pagination: { page: 1, limit: 50, total: 1, totalPages: 1, hasMore: false },
    }) as unknown as Response;
  const Harness = () => {
    const data = useMessagesData({ urlSyncedRef: { current: true } });
    return (
      <SearchReadingNotice
        reading={data.searchReading}
        onLoadAll={data.loadAllResults}
        listTimedOut={data.listTimedOut}
      />
    );
  };

  it('offers Load all results, and it re-runs the same search with fullSearch', async () => {
    const calls = vi
      .spyOn(messageService, 'getThreads')
      .mockImplementation((_filters, _page, _limit, _order, _by, options) =>
        Promise.resolve(options?.fullSearch === true ? fullAnswer() : timedOutAnswer(true))
      );
    render(<Harness />);
    await waitFor(() => expect(screen.getByText(STOPPED)).toBeTruthy());
    expect(screen.queryByText(OLD_TIMEOUT)).toBeNull();
    expect(calls.mock.calls[0][5]?.fullSearch).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Load all results' }));

    await waitFor(() => expect(screen.queryByText(STOPPED)).toBeNull());
    const last = calls.mock.calls[calls.mock.calls.length - 1];
    expect(last[5]?.fullSearch).toBe(true);
    expect(last[0]).toMatchObject({ search: 'refund' });
    expect(screen.queryByRole('button', { name: 'Load all results' })).toBeNull();
  });

  it('CONTROL: an old-limit timeout (no deadline) keeps the plain notice and no button', async () => {
    vi.spyOn(messageService, 'getThreads').mockResolvedValue(timedOutAnswer(false));
    render(<Harness />);
    await waitFor(() => expect(screen.getByText(OLD_TIMEOUT)).toBeTruthy());
    expect(screen.queryByText(STOPPED)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Load all results' })).toBeNull();
  });

  it('a full search that times out too (no deadline) offers no Load all again', async () => {
    vi.spyOn(messageService, 'getThreads').mockImplementation(
      (_filters, _page, _limit, _order, _by, options) =>
        Promise.resolve(timedOutAnswer(options?.fullSearch !== true))
    );
    render(<Harness />);
    fireEvent.click(await screen.findByRole('button', { name: 'Load all results' }));
    await waitFor(() => expect(screen.getByText(OLD_TIMEOUT)).toBeTruthy());
    expect(screen.queryByRole('button', { name: 'Load all results' })).toBeNull();
  });

  it('the "found in other views" notice offers it too when the limit cut the page', () => {
    const onLoadAll = vi.fn();
    const cut = { ...reading(true), timedOut: true };
    const { rerender } = render(
      <SearchReadingNotice reading={cut} elsewhere={3} onLoadAll={onLoadAll} />
    );
    expect(screen.getByText(/did not finish in time/)).toBeTruthy();
    // A notice with a control is a labelled status, like the "may be incomplete" one.
    expect(screen.getByRole('status', { name: 'Search not finished' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Load all results' }));
    expect(onLoadAll).toHaveBeenCalledTimes(1);
    rerender(
      <SearchReadingNotice
        reading={{ ...reading(), timedOut: true }}
        elsewhere={3}
        onLoadAll={onLoadAll}
      />
    );
    expect(screen.queryByRole('button', { name: 'Load all results' })).toBeNull();
    expect(screen.queryByRole('status', { name: 'Search not finished' })).toBeNull();
    expect(screen.getByRole('alert')).toBeTruthy();
  });

  it('the "found in other views" notice keeps no button for a caller without Load all', () => {
    render(<SearchReadingNotice reading={{ ...reading(true), timedOut: true }} elsewhere={2} />);
    expect(screen.getByText(/did not finish in time/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Load all results' })).toBeNull();
    expect(screen.getByRole('alert')).toBeTruthy();
  });

  it('a Load all that fails frees the button and keeps the notice, so it can be tried again', async () => {
    let failFull: (error: Error) => void = () => undefined;
    const calls = vi
      .spyOn(messageService, 'getThreads')
      .mockImplementation((_filters, _page, _limit, _order, _by, options) =>
        options?.fullSearch === true
          ? new Promise<Response>((_resolve, reject) => {
              failFull = reject;
            })
          : Promise.resolve(timedOutAnswer(true))
      );
    render(<Harness />);
    const element = await screen.findByRole('button', { name: 'Load all results' });
    fireEvent.click(element);
    await waitFor(() => expect(element.getAttribute('aria-disabled')).toBe('true'));
    expect(calls.mock.calls[calls.mock.calls.length - 1][5]?.fullSearch).toBe(true);
    await act(async () => {
      failFull(new Error('network down'));
      await Promise.resolve();
    });
    await waitFor(() => expect(element.getAttribute('aria-disabled')).not.toBe('true'));
    expect(screen.getByText(STOPPED)).toBeTruthy();
  });

  it('a caller that offers no Load all (tickets) keeps the plain timed-out notice', () => {
    render(<SearchReadingNotice reading={{ ...reading(true), timedOut: true }} />);
    expect(screen.getByText(OLD_TIMEOUT)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Load all results' })).toBeNull();
  });
});
