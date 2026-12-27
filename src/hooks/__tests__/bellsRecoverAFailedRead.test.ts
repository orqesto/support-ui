/**
 * A bell whose own read FAILED re-reads once when the socket first connects; a bell whose read
 * succeeded does not (the first connect re-read everything, a duplicate on every page load).
 *
 * Before: the three bells re-read on the raw `connect`, the first one included, which also repaired
 * a mount read that had failed. They then re-read only on SOCKET_RECONNECTED_EVENT, and a mount
 * read refused with 500, 429 or a failed session renewal left the bell empty until the next
 * notification or a real reconnect.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { SOCKET_FIRST_CONNECTED_EVENT, SOCKET_RECONNECTED_EVENT } from '@/lib/socketEvents';

type Config = { params?: { kind?: string; excludeKinds?: string } };
type Answer = () => Promise<unknown>;
const empty = () =>
  Promise.resolve({ data: { data: { notifications: [], total: 0, unreadTotal: 0 } } });
// The answers the bell reads get, in order; once used up, an empty list.
const answers: Answer[] = [];
const get = vi.fn<(url: string, config?: Config) => Promise<unknown>>();

vi.mock('@/services/notificationsByKind.service', async () => {
  const { apiClient } = await import('@/lib/api-client');
  return {
    fetchNotificationsOfKind: (kind: string) =>
      apiClient.get('/api/notifications', { params: { kind } }),
  };
});
vi.mock('@/lib/api-client', () => ({
  apiClient: {
    get: (url: string, config?: Config) => get(url, config),
    patch: () => Promise.resolve({ data: {} }),
    put: () => Promise.resolve({ data: {} }),
  },
}));
const handlers = vi.hoisted(() => new Map<string, Set<(data?: unknown) => void>>());
vi.mock('@/lib/socketManager', () => ({
  getSocket: () => ({}),
  releaseSocket: () => {},
  subscribeToEvent: (event: string, handler: (data?: unknown) => void) => {
    handlers.set(event, (handlers.get(event) ?? new Set()).add(handler));
  },
  unsubscribeFromEvent: (event: string, handler: (data?: unknown) => void) => {
    handlers.get(event)?.delete(handler);
  },
}));
vi.mock('@/stores/authStore', () => ({
  useAuthStore: (selector: (state: unknown) => unknown) =>
    selector({ selectedOrganizationId: 4, user: { organizationId: 4, role: 'support' } }),
}));
vi.mock('@/hooks/useDepartmentContextKey', () => ({ useDepartmentContextKey: () => '' }));
vi.mock('@/services/notificationSettingsService', () => ({
  fetchNotificationSettings: () => Promise.resolve({ lines: [] }),
}));

const { useSLANotifications } = await import('../useSLANotifications');
const { useTokenLimitAlerts, TOKEN_LIMIT_REACHED_KIND } = await import('../useTokenLimitAlerts');
const { useWorkAlerts } = await import('../useWorkAlerts');

/** Each bell, and how to tell ITS read among the requests (one per read: work alerts send 5). */
const BELLS = [
  {
    name: 'useSLANotifications',
    useBell: (): unknown => useSLANotifications(),
    isRead: (config?: Config) => config?.params?.excludeKinds !== undefined,
  },
  {
    name: 'useTokenLimitAlerts',
    useBell: (): unknown => useTokenLimitAlerts(),
    isRead: (config?: Config) => config?.params?.kind === TOKEN_LIMIT_REACHED_KIND,
  },
  {
    name: 'useWorkAlerts',
    useBell: (): unknown => useWorkAlerts(),
    isRead: (config?: Config) => config?.params?.kind === 'conversation_assigned',
  },
];

const failWith =
  (fields: Record<string, unknown>): Answer =>
  () =>
    Promise.reject(Object.assign(new Error('refused'), fields));
const emit = (event: string) => {
  for (const handler of handlers.get(event) ?? []) handler(undefined);
};
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 30)));

beforeEach(() => {
  answers.splice(0);
  handlers.clear();
  get.mockReset();
});
afterEach(() => cleanup());

describe.each(BELLS)('$name after its own read failed', ({ useBell, isRead }) => {
  const reads = () => get.mock.calls.filter(([, config]) => isRead(config)).length;
  beforeEach(() => {
    get.mockImplementation((_url, config) =>
      isRead(config) ? (answers.shift() ?? empty)() : empty()
    );
  });

  it.each([
    ['500', { status: 500 }],
    ['429', { status: 429 }],
    ['a failed session renewal', { response: { status: 401 } }],
  ])(
    'a mount read refused with %s re-reads exactly once on the first connect',
    async (_, error) => {
      answers.push(failWith(error));
      renderHook(useBell);
      await waitFor(() => expect(reads()).toBe(1));
      await settle();
      act(() => emit(SOCKET_FIRST_CONNECTED_EVENT));
      await waitFor(() => expect(reads()).toBe(2));
      await settle();
      expect(reads()).toBe(2);
    }
  );

  it('a re-read refused again (429) is not retried on a later first connect', async () => {
    answers.push(failWith({ status: 429 }), failWith({ status: 429 }));
    renderHook(useBell);
    await waitFor(() => expect(reads()).toBe(1));
    await settle();
    act(() => emit(SOCKET_FIRST_CONNECTED_EVENT));
    await waitFor(() => expect(reads()).toBe(2));
    await settle();
    act(() => emit(SOCKET_FIRST_CONNECTED_EVENT));
    await settle();
    expect(reads()).toBe(2);
  });

  it('a mount read that succeeded reads nothing on the first connect', async () => {
    renderHook(useBell);
    await waitFor(() => expect(reads()).toBe(1));
    await settle();
    act(() => emit(SOCKET_FIRST_CONNECTED_EVENT));
    await settle();
    expect(reads()).toBe(1);
  });

  it('a cancelled mount read is not a failure: nothing on the first connect', async () => {
    answers.push(failWith({ code: 'ERR_CANCELED' }));
    renderHook(useBell);
    await waitFor(() => expect(reads()).toBe(1));
    await settle();
    act(() => emit(SOCKET_FIRST_CONNECTED_EVENT));
    await settle();
    expect(reads()).toBe(1);
  });

  it('the socket connected while the mount read was on its way, then it failed: one re-read', async () => {
    let refuse: (error: unknown) => void = () => undefined;
    answers.push(
      () =>
        new Promise((_, reject) => {
          refuse = reject;
        })
    );
    renderHook(useBell);
    await waitFor(() => expect(reads()).toBe(1));
    act(() => emit(SOCKET_FIRST_CONNECTED_EVENT));
    act(() => refuse(Object.assign(new Error('refused'), { status: 500 })));
    await waitFor(() => expect(reads()).toBe(2));
    await settle();
    expect(reads()).toBe(2);
  });

  it('control: a reconnect still re-reads, failed read or not', async () => {
    renderHook(useBell);
    await waitFor(() => expect(reads()).toBe(1));
    act(() => emit(SOCKET_RECONNECTED_EVENT));
    // Work alerts join socket pings for 500 ms.
    await waitFor(() => expect(reads()).toBe(2), { timeout: 2_000 });
  });
});

/**
 * A read that fails AFTER the socket connected (a re-read on a reconnect, a notification, a
 * workspace switch) has no connect left to repair it: one delayed re-read, 10-20 s later.
 */
describe.each(BELLS)('$name, a read failing after the socket connected', ({ useBell, isRead }) => {
  const reads = () => get.mock.calls.filter(([, config]) => isRead(config)).length;
  const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  /** Mount read succeeds, the socket connects, then the next reads get `later` in order. */
  const failAfterConnect = async (...later: Answer[]) => {
    const view = renderHook(useBell);
    await advance(0);
    act(() => emit(SOCKET_FIRST_CONNECTED_EVENT));
    answers.push(...later);
    act(() => emit(SOCKET_RECONNECTED_EVENT));
    // Work alerts join socket pings for 500 ms.
    await advance(600);
    expect(reads()).toBe(2);
    return view;
  };
  beforeEach(() => {
    vi.useFakeTimers();
    get.mockImplementation((_url, config) =>
      isRead(config) ? (answers.shift() ?? empty)() : empty()
    );
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('re-reads exactly once after the delay, none before', async () => {
    await failAfterConnect(failWith({ status: 500 }));
    await advance(9_000);
    expect(reads()).toBe(2);
    await advance(11_000);
    expect(reads()).toBe(3);
    await advance(3_600_000);
    expect(reads()).toBe(3);
  });

  it('a 429 naming 60 s is re-read only after 60 s', async () => {
    await failAfterConnect(failWith({ status: 429, data: { retryAfter: 60 } }));
    await advance(59_000);
    expect(reads()).toBe(2);
    await advance(1_000);
    expect(reads()).toBe(3);
  });

  it('the delayed re-read failing too reads nothing more', async () => {
    await failAfterConnect(failWith({ status: 500 }), failWith({ status: 500 }));
    await advance(20_000);
    expect(reads()).toBe(3);
    await advance(3_600_000);
    expect(reads()).toBe(3);
  });

  it('a reconnect late in the wait reads once, and the delayed re-read is dropped', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0); // the wait is 10 s
    let failedAt = 0;
    await failAfterConnect(() => {
      failedAt = Date.now();
      return failWith({ status: 500 })();
    });
    // 200 ms before the wait ends: work alerts' coalesced re-read lands after it.
    await advance(failedAt + 9_800 - Date.now());
    act(() => emit(SOCKET_RECONNECTED_EVENT));
    await advance(600);
    expect(reads()).toBe(3);
    await advance(3_600_000);
    expect(reads()).toBe(3);
  });

  it('unmounted during the wait: no timer left, no request', async () => {
    const view = await failAfterConnect(failWith({ status: 500 }));
    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
    await advance(3_600_000);
    expect(reads()).toBe(2);
  });

  it('connected while a read was on its way, unmounted, then it failed: nothing', async () => {
    let refuse: (error: unknown) => void = () => undefined;
    answers.push(
      () =>
        new Promise((_, reject) => {
          refuse = reject;
        })
    );
    const view = renderHook(useBell);
    await advance(0);
    act(() => emit(SOCKET_FIRST_CONNECTED_EVENT));
    view.unmount();
    refuse(Object.assign(new Error('refused'), { status: 500 }));
    await advance(3_600_000);
    expect(reads()).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a cancelled read is not a failure: nothing after any time', async () => {
    await failAfterConnect(failWith({ code: 'ERR_CANCELED' }));
    await advance(3_600_000);
    expect(reads()).toBe(2);
  });

  it('a mount read failing before the connect: the connect re-reads, the delay adds nothing', async () => {
    answers.push(failWith({ status: 500 }));
    renderHook(useBell);
    await advance(0);
    expect(reads()).toBe(1);
    act(() => emit(SOCKET_FIRST_CONNECTED_EVENT));
    await advance(0);
    expect(reads()).toBe(2);
    await advance(3_600_000);
    expect(reads()).toBe(2);
  });
});
