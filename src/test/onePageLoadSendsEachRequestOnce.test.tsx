/**
 * One page load sends each request once — the socket's first connect included.
 *
 * Measured on a customer's deployment 2026-12-24, one /threads load: the SLA bell list twice, the
 * bell kinds (`/by-kind`) three times and the board twice. Three bell hooks re-read on the raw
 * `connect`, which also fires on the FIRST connect, right after their mount read; the lane counts
 * and the view pills each sent their own board request at the same moment. A RECONNECT must still
 * re-read (what was emitted while the socket was down is lost): that is the control below.
 *
 * Same stand-ins as idleTabSendsNothing.test.tsx: requests recorded under axios, a fake socket.
 */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import type * as IdleModule from '@/lib/userIdle';
import { emptyBellAnswer, recordRequests, type FakeAnswer } from '@/test/recordedRequests';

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
/** Paths whose NEXT answer is a 500 (each one used once). */
const failOnce = new Set<string>();
const serverError: FakeAnswer = { status: 500, body: { success: false, error: 'Server error' } };
const recorder = recordRequests((path, method, search) => {
  if (method === 'GET' && failOnce.delete(path)) return serverError;
  return ANSWERS[path] ?? emptyBellAnswer(path, search) ?? {};
});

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

const MEASURED_TWICE = [
  'GET /api/notifications',
  'GET /api/notifications/by-kind',
  'POST /api/messages/threads/board',
];
/** Timed polls repeat by design; the mount alone takes ~10 s of (fake) time here. */
const POLLS = new Set(['GET /api/integrations/processing-summary']);
const sent = () => recorder.requests.map((entry) => `${entry.method} ${entry.path}`);
const repeated = (paths: string[]) =>
  [...new Set(paths.filter((path, index) => paths.indexOf(path) !== index))].sort();

it('a /threads load sends each request once, the first socket connect included', async () => {
  touch();
  recorder.clear();
  await mountAt('/threads');
  // Control: the page and the three measured reads are there, or "once" proves nothing.
  expect(sent()).toContain('POST /api/messages/threads/search');
  for (const path of MEASURED_TWICE) expect(sent()).toContain(path);

  act(() => push('connect'));
  // Under the 15 s processing-summary poll, past the 500 ms work-alert coalescing.
  await advance(6_000);
  expect(repeated(sent()).filter((path) => !POLLS.has(path))).toEqual([]);

  // Control: a RECONNECT still re-reads the bells (after the 0–5 s spread).
  recorder.clear();
  act(() => push('connect'));
  await advance(6_000);
  expect(sent()).toEqual(
    expect.arrayContaining(['GET /api/notifications', 'GET /api/notifications/by-kind'])
  );
  cleanup();
  await advance(10_000);
}, 120_000);

it('a bell whose mount read failed reads once more on the first connect — and only that bell', async () => {
  // A new page: the previous test's socket and its handlers are gone.
  sockets.handlers.clear();
  touch();
  recorder.clear();
  failOnce.add('/api/notifications');
  await mountAt('/threads');
  const slaReads = () => sent().filter((path) => path === 'GET /api/notifications').length;
  // Control: the mount read happened, and it was the one refused.
  expect(slaReads()).toBe(1);
  expect(failOnce.size).toBe(0);
  const before = sent().filter((path) => !POLLS.has(path)).length;

  act(() => push('connect'));
  await advance(6_000);
  // Exactly one more request, the refused bell's; nothing else is read again.
  expect(slaReads()).toBe(2);
  expect(sent().filter((path) => !POLLS.has(path))).toHaveLength(before + 1);
  cleanup();
  await advance(10_000);
}, 120_000);
