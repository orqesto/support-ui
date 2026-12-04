/** The request gate, through the real api-client, with every request recorded under axios. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ClientModule from '@/lib/api-client';
import type * as IdleModule from '@/lib/userIdle';
import type * as AuthModule from '@/stores/authStore';
import type * as ClockModule from '@/lib/sessionClock';
import { recordRequests, type FakeAnswer, type RecordedRequest } from '@/test/recordedRequests';

let requests: RecordedRequest[];
let answer: (path: string) => FakeAnswer;
let client: typeof ClientModule;
let idle: typeof IdleModule;
let auth: typeof AuthModule;
let clock: typeof ClockModule;
const touch = () => window.dispatchEvent(new Event('keydown'));
const goIdle = () => vi.advanceTimersByTimeAsync(11 * 60_000);
const paths = () => requests.map((entry) => `${entry.method} ${entry.path}`);

beforeEach(async () => {
  vi.useFakeTimers();
  localStorage.clear();
  vi.resetModules();
  answer = () => ({});
  ({ requests } = recordRequests((path) => answer(path)));
  idle = await import('@/lib/userIdle');
  client = await import('@/lib/api-client');
  auth = await import('@/stores/authStore');
  clock = await import('@/lib/sessionClock');
  auth.useAuthStore.setState({
    isAuthenticated: true,
    selectedOrganizationId: 7,
    user: { id: 1 } as never,
  });
  clock.noteSessionIssued('15m');
  idle.startUserIdleWatch();
});
afterEach(() => {
  idle.stopUserIdleWatch();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('reads of an idle tab', () => {
  it('control: an active tab’s read goes out and is recorded', async () => {
    const read = client.apiClient.get('/api/one');
    await vi.advanceTimersByTimeAsync(10);
    await read;
    expect(paths()).toEqual(['GET /api/one']);
  });

  it('wait for the first input, then go out once, after one renewal of the expired session', async () => {
    answer = (path) =>
      path === '/api/auth/refresh'
        ? { body: { data: { expiresIn: '15m' } }, delayMs: 50 }
        : { body: { data: path } };
    await goIdle();
    const reads = [
      client.apiClient.get('/api/one', { params: { a: 1 } }),
      client.apiClient.get('/api/one', { params: { a: 1 } }),
      client.apiClient.get('/api/one', { params: { a: 1 } }),
      client.apiClient.post('/api/search', { q: 'x' }, { readOnly: true }),
    ];
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(paths()).toEqual([]);

    touch();
    // A poller's own read right after the return joins the one that waited.
    reads.push(client.apiClient.get('/api/one', { params: { a: 1 } }));
    await vi.advanceTimersByTimeAsync(200);
    const answers = await Promise.all(reads);
    expect(paths()).toEqual(['POST /api/auth/refresh', 'GET /api/one', 'POST /api/search']);
    expect(answers.map((entry) => (entry.data as { data: string }).data)).toEqual([
      '/api/one',
      '/api/one',
      '/api/one',
      '/api/search',
      '/api/one',
    ]);
    // Parsed per caller: one caller changing its answer does not change another's.
    expect(answers[0].data).not.toBe(answers[1].data);
  });

  it('equal reads that can be aborted share one too; one abort does not touch the others', async () => {
    answer = () => ({ delayMs: 100 });
    await goIdle();
    const aborts = [new AbortController(), new AbortController(), new AbortController()];
    const asked = aborts.map(({ signal }) => client.apiClient.get('/api/one', { signal }));
    const [first] = asked;
    const reads = Promise.allSettled(asked);
    touch();
    await vi.advanceTimersByTimeAsync(50);
    aborts[0].abort();
    // At once, not when the shared answer lands.
    const dropped = vi.fn();
    void first.catch(dropped);
    await vi.advanceTimersByTimeAsync(1);
    expect(dropped).toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(500);
    expect((await reads).map((entry) => entry.status)).toEqual([
      'rejected',
      'fulfilled',
      'fulfilled',
    ]);
    expect(paths().filter((entry) => entry === 'GET /api/one')).toHaveLength(1);
  });

  it('reads that differ are not merged, and a failed shared read fails every caller', async () => {
    answer = (path) => (path === '/api/two' ? { status: 500, body: { error: 'x' } } : {});
    await goIdle();
    const settled = Promise.allSettled([
      client.apiClient.get('/api/one', { params: { a: 1 } }),
      client.apiClient.get('/api/one', { params: { a: 2 } }),
      client.apiClient.get('/api/two'),
      client.apiClient.get('/api/two'),
    ]);
    touch();
    await vi.advanceTimersByTimeAsync(200);
    const results = await settled;
    expect(paths().filter((entry) => entry === 'GET /api/one')).toHaveLength(2);
    expect(paths().filter((entry) => entry === 'GET /api/two')).toHaveLength(1);
    expect(results.map((entry) => entry.status)).toEqual([
      'fulfilled',
      'fulfilled',
      'rejected',
      'rejected',
    ]);
    expect((results[3] as PromiseRejectedResult).reason).toMatchObject({ status: 500 });
  });

  it('a read asked after one was sent (an event, a click) never takes that older answer', async () => {
    let version = 1;
    answer = () => ({ delayMs: 1_500, body: { data: version } });
    await goIdle();
    const first = client.apiClient.get('/api/one');
    touch();
    await vi.advanceTimersByTimeAsync(500);
    version = 2; // a customer writes; the event asks again
    const second = client.apiClient.get('/api/one');
    await vi.advanceTimersByTimeAsync(5_000);
    expect((await first).data).toEqual({ data: 1 });
    expect((await second).data).toEqual({ data: 2 });
  });

  it('waiting reads are bounded: equal ones and in all; the oldest is cancelled', async () => {
    await goIdle();
    const equal = Array.from({ length: 50 }, () => client.apiClient.get('/api/one'));
    const other = Array.from({ length: 400 }, (_, index) =>
      client.apiClient.get(`/api/x/${index}`)
    );
    const all = Promise.allSettled([...equal, ...other]);
    await vi.advanceTimersByTimeAsync(1_000);
    touch();
    await vi.advanceTimersByTimeAsync(2_000);
    const sent = (await all).map((entry) => entry.status === 'fulfilled');
    expect(sent.filter(Boolean)).toHaveLength(200);
    expect(sent.at(-1)).toBe(true); // the newest is kept
  });

  it('a read asked after a write never shares one sent before it', async () => {
    answer = (path) => ({ delayMs: path === '/api/one' ? 500 : 1 });
    await goIdle();
    const held = client.apiClient.get('/api/one');
    touch();
    await vi.advanceTimersByTimeAsync(50);
    const write = client.apiClient.post('/api/one', {});
    await vi.advanceTimersByTimeAsync(5);
    const after = client.apiClient.get('/api/one');
    await vi.advanceTimersByTimeAsync(2_000);
    await Promise.all([held, write, after]);
    expect(paths().filter((entry) => entry === 'GET /api/one')).toHaveLength(2);
  });

  it('a cancelled read is dropped; a read for a person who left is not sent', async () => {
    await goIdle();
    const abort = new AbortController();
    const cancelled = client.apiClient.get('/api/one', { signal: abort.signal });
    const other = client.apiClient.get('/api/two');
    const both = Promise.allSettled([cancelled, other]);
    await vi.advanceTimersByTimeAsync(0);
    abort.abort();
    auth.useAuthStore.setState({ user: { id: 2 } as never });
    touch();
    await vi.advanceTimersByTimeAsync(200);
    expect((await both).map((entry) => entry.status)).toEqual(['rejected', 'rejected']);
    expect(paths()).not.toContain('GET /api/one');
    expect(paths()).not.toContain('GET /api/two');
  });
});

describe('work in progress', () => {
  it('a write goes out from an idle tab: the next part of an upload, a reply being sent', async () => {
    await goIdle();
    const write = client.apiClient.post('/api/part', {});
    await vi.advanceTimersByTimeAsync(50);
    await write;
    expect(paths()).toContain('POST /api/part');
  });

  it('a progress read marked duringIdle goes out for an hour of idle, then waits', async () => {
    await goIdle();
    const early = client.apiClient.get('/api/progress', { duringIdle: true });
    await vi.advanceTimersByTimeAsync(100);
    await early;
    expect(paths()).toContain('GET /api/progress');
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    requests.splice(0);
    const late = client.apiClient.get('/api/progress', { duringIdle: true });
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(paths()).toEqual([]);
    touch();
    await vi.advanceTimersByTimeAsync(100);
    await late;
  });
});

describe('what a failed renewal means', () => {
  const ask = async (status: number) => {
    answer = (path) => (path === '/api/auth/refresh' ? { status } : { status: 401, body: {} });
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { pathname: '/threads', search: '', hash: '', href: '' },
    });
    const drafts = await import('@/lib/unsentDrafts');
    const key = drafts.unsentDraftKey(1, 7, 'thread:5') as string;
    drafts.writeUnsentDraft(key, 'half a reply');
    const result = client.apiClient.get('/api/one').catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(500);
    await result;
    return {
      signedIn: auth.useAuthStore.getState().isAuthenticated,
      draft: drafts.readUnsentDraft(key),
      drafts,
      key,
    };
  };
  const realLocation = Object.getOwnPropertyDescriptor(window, 'location');
  afterEach(() => {
    if (realLocation) Object.defineProperty(window, 'location', realLocation);
  });

  it.each([500, 503])('%s: the server was late, the person stays signed in', async (status) => {
    expect((await ask(status)).signedIn).toBe(true);
  });

  it('401: the session ended — signed out, the unsent text kept for the same person only', async () => {
    const { signedIn, draft, drafts, key } = await ask(401);
    expect(signedIn).toBe(false);
    expect(draft).toBe('half a reply');
    auth.useAuthStore.getState().login(null, { id: 1 } as never);
    expect(drafts.readUnsentDraft(key)).toBe('half a reply');
    auth.useAuthStore.getState().login(null, { id: 2 } as never);
    expect(drafts.readUnsentDraft(key)).toBeNull();
  });

  it('control: signing out by hand removes the unsent text', async () => {
    const drafts = await import('@/lib/unsentDrafts');
    const key = drafts.unsentDraftKey(1, 7, 'thread:5') as string;
    drafts.writeUnsentDraft(key, 'half a reply');
    auth.useAuthStore.getState().logout();
    expect(drafts.readUnsentDraft(key)).toBeNull();
  });
});

describe('two tabs, one set of cookies', () => {
  /** Web Locks as a browser gives them: one holder per name, across "tabs". */
  const fakeLocks = () => {
    let tail: Promise<unknown> = Promise.resolve();
    return {
      request: (_name: string, _options: unknown, run: () => Promise<void>) => {
        const turn = tail.then(run);
        tail = turn.catch(() => undefined);
        return turn;
      },
    };
  };

  it('both renew in the same moment: one request; both know the new token', async () => {
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { locks: fakeLocks() }));
    answer = () => ({ body: { data: { expiresIn: '15m' } }, delayMs: 100 });
    vi.resetModules();
    const otherTab = await import('@/lib/api-client');
    const otherClock = await import('@/lib/sessionClock');
    await vi.advanceTimersByTimeAsync(16 * 60_000);
    const both = Promise.all([client.ensureFreshSession(), otherTab.ensureFreshSession()]);
    await vi.advanceTimersByTimeAsync(1_000);
    await both;
    expect(paths()).toEqual(['POST /api/auth/refresh']);
    expect(clock.isAccessTokenExpired()).toBe(false);
    expect(otherClock.isAccessTokenExpired()).toBe(false);
  });

  it('a renewal that failed in one tab is tried by the other', async () => {
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { locks: fakeLocks() }));
    let asked = 0;
    answer = () => (++asked === 1 ? { status: 503 } : { body: { data: { expiresIn: '15m' } } });
    vi.resetModules();
    const otherTab = await import('@/lib/api-client');
    await vi.advanceTimersByTimeAsync(16 * 60_000);
    const both = Promise.allSettled([client.ensureFreshSession(), otherTab.ensureFreshSession()]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect((await both).map((entry) => entry.status)).toEqual(['rejected', 'fulfilled']);
  });

  it('a lock that never comes does not block renewal', async () => {
    vi.stubGlobal(
      'navigator',
      Object.assign(Object.create(navigator), {
        locks: {
          request: (_name: string, { signal }: { signal: AbortSignal }) =>
            new Promise((_resolve, reject) =>
              signal.addEventListener('abort', () => reject(new Error('AbortError')))
            ),
        },
      })
    );
    const renewal = client.ensureFreshSession();
    await vi.advanceTimersByTimeAsync(9_000);
    expect(paths()).toEqual([]);
    await vi.advanceTimersByTimeAsync(2_000);
    await renewal;
    expect(paths()).toEqual(['POST /api/auth/refresh']);
  });
});
