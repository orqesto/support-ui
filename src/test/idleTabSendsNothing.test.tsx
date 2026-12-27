/**
 * The whole app, nobody touching it: after 10 minutes it sends nothing for an hour. Requests are
 * recorded under axios (recordRequests); the socket is a stand-in that can push events.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import type * as IdleModule from '@/lib/userIdle';
import { emptyBellAnswer, recordRequests, type FakeAnswer } from '@/test/recordedRequests';

const MINUTE = 60_000;

type Handler = (data?: unknown) => void;
const sockets = vi.hoisted(() => ({
  handlers: new Map<string, Set<Handler>>(),
  emitted: [] as { event: string; payload: unknown }[],
}));
vi.mock('socket.io-client', () => ({
  io: () => {
    const socket = {
      connected: true,
      id: 'fake',
      on: (event: string, handler: Handler) => {
        const known = sockets.handlers.get(event) ?? new Set<Handler>();
        sockets.handlers.set(event, known.add(handler));
        return socket;
      },
      off: (event: string, handler: Handler) => {
        sockets.handlers.get(event)?.delete(handler);
        return socket;
      },
      emit: (event: string, payload: unknown) => void sockets.emitted.push({ event, payload }),
      timeout: () => ({
        emitWithAck: (event: string, payload: { conversationIds?: number[] }) => {
          sockets.emitted.push({ event, payload });
          const ids = payload?.conversationIds ?? [];
          return Promise.resolve({
            ok: true,
            organizationId: 7,
            settings: { heartbeatMs: 20_000, writingIdleMs: 10_000, awayAfterMs: 300_000 },
            mapped: Object.fromEntries(ids.map((id) => [id, id])),
            viewers: {},
            threads: [],
          });
        },
      }),
      connect: () => undefined,
      disconnect: () => undefined,
    };
    return socket;
  },
}));
const push = (event: string, data: unknown = {}) =>
  sockets.handlers.get(event)?.forEach((handler) => handler(data));

const ok = (data: unknown): FakeAnswer => ({ body: { success: true, data } });
const absent: FakeAnswer = { status: 404, body: { success: false, error: 'Not found' } };
const message = {
  id: 5,
  conversationId: 5,
  organizationId: 7,
  departmentId: 1,
  subject: 'Hello',
  body: 'Hello',
  type: 'email',
  status: 'open',
  direction: 'inbound',
  from: 'person@example.com',
  receivedAt: '2026-12-01T08:00:00Z',
  createdAt: '2026-12-01T08:00:00Z',
};
/** What a page cannot draw from an empty list. Everything else answers `data: []`. */
const ANSWERS: Record<string, FakeAnswer> = {
  '/api/auth/refresh': ok({ expiresIn: '15m' }),
  '/api/notifications/counts': ok({}),
  '/api/health/status': { body: { services: {} } },
  '/api/messages/5': ok(message),
  '/api/tickets/5': ok({ id: 5, ticketNumber: 'T-5', title: 'Hello', status: 'open' }),
  '/api/knowledge-base/engine/summary': absent,
  '/api/admin/platform/data-size': absent,
  '/api/admin/platform/api-copies': absent,
  '/api/admin/license-status': absent,
};
const recorder = recordRequests(
  (path, _method, search) => ANSWERS[path] ?? emptyBellAnswer(path, search) ?? {}
);

let idle: typeof IdleModule;
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const touch = () => act(() => void window.dispatchEvent(new Event('pointerdown')));

const mountAt = async (path: string) => {
  window.history.replaceState(null, '', path);
  const [{ default: App }, { QueryClientProvider }, { queryClient }, { ThemeProvider }] =
    await Promise.all([
      import('@/App'),
      import('@tanstack/react-query'),
      import('@/lib/queryClient'),
      import('@/contexts/ThemeContext'),
    ]);
  const view = render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <App />
      </ThemeProvider>
    </QueryClientProvider>
  );
  // The pages load lazily: wait (in real time) until their code is here and nothing more comes.
  for (let round = 0; round < 5; round++) {
    await act(() => vi.dynamicImportSettled());
    await advance(2_000);
  }
  return view;
};

beforeAll(async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date('2026-12-01T09:00:00Z'));
  vi.stubGlobal('__APP_VERSION__', '0.0.0');
  vi.stubGlobal('__GIT_SHA__', 'dev');
  vi.stubGlobal('__BUILD_TIME__', '2026-01-01T00:00:00Z');
  vi.stubGlobal('scrollTo', () => undefined);
  Element.prototype.scrollIntoView = () => undefined;
  vi.stubGlobal(
    'matchMedia',
    (media: string) =>
      ({
        media,
        matches: false,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        addListener: () => undefined,
        removeListener: () => undefined,
      }) as unknown as MediaQueryList
  );
  class Observer {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal('ResizeObserver', Observer);
  vi.stubGlobal('IntersectionObserver', Observer);
  idle = await import('@/lib/userIdle');
  const { useAuthStore } = await import('@/stores/authStore');
  const { pauseQueriesWhileIdle } = await import('@/lib/queryClient');
  const { startSessionRenewal } = await import('@/lib/sessionRenewal');
  const { noteSessionIssued } = await import('@/lib/sessionClock');
  useAuthStore.setState({
    isAuthenticated: true,
    selectedOrganizationId: 7,
    user: {
      id: 1,
      email: 'agent@example.com',
      firstName: 'Ann',
      lastName: 'Agent',
      role: 'admin',
      organizationRole: 'org_admin',
      organizationId: 7,
    } as never,
  });
  noteSessionIssued('15m');
  idle.startUserIdleWatch();
  pauseQueriesWhileIdle();
  startSessionRenewal();
}, 60_000);

afterAll(() => {
  cleanup();
  idle.stopUserIdleWatch();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe.each([
  ['/dashboard', '/api/health/status'],
  ['/threads', '/api/messages/threads/search'],
  ['/threads/5', '/api/messages/5/thread'],
  ['/tickets', '/api/tickets/search'],
  ['/tickets/5', '/api/tickets/5/comments'],
  ['/settings', '/api/auth/sessions'],
  ['/knowledge-base', '/api/knowledge-base/engine/summary'],
  ['/console/platform/system', '/api/admin/queue-status'],
  ['/console/platform/maintenance', '/api/admin/maintenance/job-activity'],
])('%s', (path, ownRead) => {
  it('polls while used, sends nothing while idle, reads once on return', async () => {
    touch();
    recorder.clear();
    await mountAt(path);
    // Control: the page itself is there, not only the frame around it.
    expect(recorder.requests.map((entry) => entry.path)).toContain(ownRead);

    expect(screen.queryByText('Something went wrong')).toBeNull();

    // Control: used, the same tree does poll — and the recorder sees it.
    recorder.clear();
    for (let minute = 0; minute < 5; minute++) {
      await advance(MINUTE);
      touch();
    }
    const used = recorder.requests.map((entry) => entry.path);
    expect(used.length).toBeGreaterThan(3);

    // Visible and untouched.
    expect(document.visibilityState).toBe('visible');
    await advance(10 * MINUTE);
    expect(idle.isUserIdle()).toBe(true);
    recorder.clear();
    await advance(60 * MINUTE);
    expect(recorder.requests).toEqual([]);

    // Pushes while idle: still nothing.
    act(() => {
      for (let round = 0; round < 5; round++) {
        for (const event of [...sockets.handlers.keys()]) {
          if (event === 'connect_error' || event === 'disconnect') continue;
          push(event, {
            messages: { total: 1, processed: 1 },
            conversationId: 5,
            ticketId: 5,
            organizationId: 7,
            id: round,
            kind: 'x',
          });
        }
      }
    });
    await advance(5 * MINUTE);
    expect(recorder.requests).toEqual([]);

    // The first input: one renewal, first; then each read once.
    touch();
    await advance(3_000);
    const paths = recorder.requests.map((entry) => `${entry.method} ${entry.path}`);
    expect(paths[0]).toBe('POST /api/auth/refresh');
    expect(paths.filter((entry) => entry === 'POST /api/auth/refresh')).toHaveLength(1);
    expect(paths.length).toBeGreaterThan(1);
    const asked = recorder.requests.map((entry) => entry.asked);
    expect(asked.filter((entry, index) => asked.indexOf(entry) !== index)).toEqual([]);
    cleanup();
    await advance(10_000);
  }, 120_000);
});

it('a profile read refused at a reload: 401 (expired) keeps the drafts, 403 (refused) does not', async () => {
  for (const [status, kept] of [
    [401, [{ keepDrafts: true }]],
    [403, []],
  ] as const) {
    const { useAuthStore } = await import('@/stores/authStore');
    const real = useAuthStore.getState().logout;
    const logout = vi.fn();
    const { userService } = await import('@/services/user.service');
    const read = vi
      .spyOn(userService, 'getCurrentUser')
      .mockRejectedValue(Object.assign(new Error('refused'), { status }));
    useAuthStore.setState({ logout, isAuthenticated: true, user: { id: 1 } as never });
    await mountAt('/dashboard');
    expect(logout.mock.calls[0]).toEqual(kept);
    cleanup();
    read.mockRestore();
    useAuthStore.setState({ logout: real });
  }
});
