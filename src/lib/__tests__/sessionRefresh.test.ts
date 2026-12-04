/**
 * What a 401 means, now that an access token lasts fifteen minutes instead of seven days.
 *
 * Before refresh tokens, "401 → sign out and go to /login" was defensible: a 401 essentially
 * only happened when a week-old session ended. With a 15-minute token the same rule bounces an
 * active user to the login screen four times an hour, mid-task, while a valid refresh token sits
 * in their cookie jar.
 *
 * Two properties are load-bearing and neither is visible by reading the happy path:
 *
 *  1. **Single-flight.** The app fires many requests at once, so one expired token produces a
 *     BURST of 401s. Refreshing per-401 would rotate the same refresh token several times in the
 *     same instant, which the backend correctly reads as token reuse — and answers by revoking
 *     the entire family. Racing to renew the session is the thing that destroys it.
 *  2. **409 is success.** It is the backend saying another tab won the rotation and the fresh
 *     cookies are already on this browser. Treating it as a failure signs out anyone with two
 *     tabs open — the exact bug the backend's 409 exists to prevent.
 */
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import {
  readUnsentDraft,
  resetUnsentDraftPruneForTests,
  unsentDraftKey,
  writeUnsentDraft,
} from '@/lib/unsentDrafts';
import axios, { type AxiosResponse } from 'axios';
import {
  apiClient,
  ensureFreshSession,
  handleResponseError,
  noteSessionFromResponse,
  refreshRetryInMs,
  resetRefreshRefusal,
} from '@/lib/api-client';
import { afterRefusedRenewal, endSessionAndRedirect } from '@/lib/socketManager';
import { useAuthStore } from '@/stores/authStore';
import {
  clearSessionClock,
  FALLBACK_ACCESS_TTL_MS,
  getAccessTtlMs,
  onSessionRenewed,
} from '@/lib/sessionClock';

/** The success shape the interceptor receives; only `data` matters to what is under test. */
const asResponse = (body: unknown): AxiosResponse =>
  ({ data: body, status: 200, statusText: 'OK', headers: {}, config: {} }) as AxiosResponse;

/** A realistic axios failure, shaped the way the interceptor actually receives one. */
const failure = (status: number, url: string, data: unknown = { error: 'nope' }) =>
  Object.assign(new Error(`Request failed with status code ${status}`), {
    isAxiosError: true,
    response: { status, data },
    config: { url, method: 'get', headers: {} },
  });

const rejection = (status: number) =>
  Object.assign(new Error(`Request failed with status code ${status}`), {
    isAxiosError: true,
    response: { status, data: {} },
  });

let assignedHref: string | null = null;

beforeEach(() => {
  assignedHref = null;
  vi.restoreAllMocks();
  // jsdom refuses a real navigation; capture the assignment instead.
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: {
      pathname: '/threads',
      set href(value: string) {
        assignedHref = value;
      },
      get href() {
        return assignedHref ?? '';
      },
    },
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a 401 is a question, not a verdict', () => {
  it('refreshes and REPLAYS the original request instead of signing the user out', async () => {
    const refresh = vi.spyOn(axios, 'post').mockResolvedValue({ data: { success: true } });
    const replay = vi
      .spyOn(apiClient, 'request')
      .mockResolvedValue({ data: { conversations: [] } });
    const logout = vi.spyOn(useAuthStore.getState(), 'logout');

    const result = await handleResponseError(failure(401, '/api/messages/threads'));

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(replay).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ data: { conversations: [] } });
    expect(logout).not.toHaveBeenCalled();
    expect(assignedHref).toBeNull();
  });

  it('THE BURST: ten simultaneous 401s produce exactly ONE refresh', async () => {
    // Not an optimisation. Ten rotations of one refresh token in the same instant is textbook
    // reuse, and the backend answers reuse by revoking the whole family — so without
    // single-flight, an expired token would log the user out rather than renew them.
    const refresh = vi
      .spyOn(axios, 'post')
      .mockImplementation(
        () => new Promise((resolve) => setTimeout(() => resolve({ data: {} }), 5))
      );
    vi.spyOn(apiClient, 'request').mockResolvedValue({ data: 'ok' });

    await Promise.all(
      Array.from({ length: 10 }, (_, index) =>
        handleResponseError(failure(401, `/api/thing/${index}`))
      )
    );

    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('starts a NEW refresh once the previous one has settled', async () => {
    // The single-flight promise must be released, or the next expiry an hour later would reuse a
    // long-resolved refresh and never renew anything.
    const refresh = vi.spyOn(axios, 'post').mockResolvedValue({ data: {} });

    await ensureFreshSession();
    await ensureFreshSession();

    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('treats 409 as "another tab already refreshed", not as a failure', async () => {
    vi.spyOn(axios, 'post').mockRejectedValue(rejection(409));
    vi.spyOn(axios, 'get').mockResolvedValue({ data: {} });
    vi.spyOn(apiClient, 'request').mockResolvedValue({ data: 'ok' });
    const logout = vi.spyOn(useAuthStore.getState(), 'logout');

    const result = await handleResponseError(failure(401, '/api/messages/threads'));

    expect(result).toEqual({ data: 'ok' });
    expect(logout).not.toHaveBeenCalled();
    expect(assignedHref).toBeNull();
  });

  it('signs out when the refresh itself is rejected — the session really is over', async () => {
    vi.spyOn(axios, 'post').mockRejectedValue(rejection(401));
    const replay = vi.spyOn(apiClient, 'request');
    const logout = vi.spyOn(useAuthStore.getState(), 'logout');

    await expect(handleResponseError(failure(401, '/api/messages/threads'))).rejects.toThrow();

    expect(replay).not.toHaveBeenCalled();
    expect(logout).toHaveBeenCalledTimes(1);
    expect(assignedHref).toBe('/login?next=%2Fthreads');
  });

  it('learns the lifetime at SIGN-IN too, so the first cycle is exact and not a fallback', () => {
    // The BE reports it from `establishSession` on every sign-in path. Reading it in the
    // response interceptor rather than in six auth services is deliberate: one place on each
    // side of the wire, so a new sign-in path cannot forget.
    clearSessionClock();

    noteSessionFromResponse(
      asResponse({ success: true, data: { auth: { expiresIn: '30m' }, user: { id: 1 } } })
    );

    expect(getAccessTtlMs()).toBe(30 * 60 * 1000);
  });

  it('is actually INSTALLED as the success interceptor, not merely exported', () => {
    // Without this the test above would keep passing while the wiring was gone — it drives the
    // function directly, so "does it work" and "does it run" are two different questions.
    const { handlers } = apiClient.interceptors.response as unknown as {
      handlers: { fulfilled?: unknown }[];
    };
    expect(handlers.some((handler) => handler.fulfilled === noteSessionFromResponse)).toBe(true);
  });

  it('ignores a response that carries no session, and never throws on an odd body (control)', () => {
    clearSessionClock();

    for (const body of [undefined, null, 'text', { data: null }, { data: { auth: {} } }]) {
      expect(() => noteSessionFromResponse(asResponse(body))).not.toThrow();
    }
    expect(getAccessTtlMs()).toBe(FALLBACK_ACCESS_TTL_MS);
  });

  it('LEARNS the lifetime the server reports, so renewal can run ahead of the next expiry', async () => {
    // The wiring most likely to rot silently: if this stops being read, renewal falls back to a
    // guess and the 401 bursts come back — with every test above still green.
    vi.spyOn(axios, 'post').mockResolvedValue({ data: { data: { expiresIn: '8h' } } });
    clearSessionClock();

    await ensureFreshSession();

    expect(getAccessTtlMs()).toBe(8 * 60 * 60 * 1000);
  });

  it('still moves the renewal clock on a 409, where there is no lifetime to learn', async () => {
    // The other tab holds that response; our cookies are just as fresh, so the schedule has to
    // advance or this tab keeps its old, already-passed due time.
    vi.spyOn(axios, 'post').mockRejectedValue(rejection(409));
    vi.spyOn(axios, 'get').mockResolvedValue({ data: {} });
    const renewed = vi.fn();
    const stop = onSessionRenewed(renewed);

    await ensureFreshSession();
    stop();

    expect(renewed).toHaveBeenCalledTimes(1);
  });

  it('never retries the same request twice, however the replay fails', async () => {
    vi.spyOn(axios, 'post').mockResolvedValue({ data: {} });
    // The replay 401s too — a revoked session, say. It must terminate, not refresh again.
    const replayed = failure(401, '/api/messages/threads');
    (replayed.config as { _sessionRetry?: boolean })._sessionRetry = true;
    const refresh = vi.spyOn(axios, 'post');

    await expect(handleResponseError(replayed)).rejects.toThrow();

    expect(refresh).not.toHaveBeenCalled();
    expect(assignedHref).toBe('/login?next=%2Fthreads');
  });
});

describe('the endpoints that must never be refreshed', () => {
  it('does not refresh a failed login — a wrong password is not an expired session', async () => {
    const refresh = vi.spyOn(axios, 'post');
    const replay = vi.spyOn(apiClient, 'request');

    await expect(
      handleResponseError(failure(401, '/api/auth/login', { error: 'Invalid credentials' }))
    ).rejects.toThrow('Invalid credentials');

    expect(refresh).not.toHaveBeenCalled();
    expect(replay).not.toHaveBeenCalled();
  });

  it('does not refresh the refresh endpoint itself', async () => {
    const refresh = vi.spyOn(axios, 'post');
    await expect(handleResponseError(failure(401, '/api/auth/refresh'))).rejects.toThrow();
    expect(refresh).not.toHaveBeenCalled();
  });

  it('DOES refresh in-session auth calls — the exclusion list is not "everything under /api/auth"', async () => {
    // `2fa/disable` and `switch-organization` are made from inside a live session. Excluding the
    // whole /api/auth prefix would make those the only requests in the app that cannot survive a
    // token expiry, which is the kind of asymmetry nobody notices until a user is bounced out of
    // the settings screen.
    const refresh = vi.spyOn(axios, 'post').mockResolvedValue({ data: {} });
    vi.spyOn(apiClient, 'request').mockResolvedValue({ data: 'ok' });

    await handleResponseError(failure(401, '/api/auth/2fa/disable'));
    await handleResponseError(failure(401, '/api/auth/switch-organization'));

    expect(refresh).toHaveBeenCalledTimes(2);
  });
});

describe('the auth pages keep their old behaviour', () => {
  it('neither refreshes nor redirects when the user is already on /login', async () => {
    (window.location as unknown as { pathname: string }).pathname = '/login';
    const refresh = vi.spyOn(axios, 'post');

    await expect(handleResponseError(failure(401, '/api/auth/login'))).rejects.toThrow();

    expect(refresh).not.toHaveBeenCalled();
    expect(assignedHref).toBeNull();
  });
});

describe('a renewal refused for rate (429) is not the end of the session', () => {
  const refused = (retryAfter: number) =>
    Object.assign(new Error('Request failed with status code 429'), {
      isAxiosError: true,
      response: {
        status: 429,
        data: {
          success: false,
          code: 'RATE_LIMITED',
          error: 'Too many session requests',
          retryAfter,
        },
      },
      config: { url: '/api/auth/refresh', method: 'post', headers: {} },
    });

  afterEach(() => {
    vi.useRealTimers();
    resetRefreshRefusal();
  });

  it('keeps the user signed in, fails only this request, and does not ask again until the wait is over', async () => {
    vi.useFakeTimers();
    const refresh = vi.spyOn(axios, 'post').mockRejectedValue(refused(120));
    const replay = vi.spyOn(apiClient, 'request').mockResolvedValue({ data: 'replayed' });
    // Earlier tests' sign-outs replace the store state, so this can be a spy that already counted.
    const logout = vi.spyOn(useAuthStore.getState(), 'logout');
    logout.mockClear();

    const first = await handleResponseError(failure(401, '/api/messages/threads')).catch(
      (err: unknown) => err
    );
    expect(first).toMatchObject({ message: /Too many session requests/, status: 429 });
    expect(logout).not.toHaveBeenCalled();
    expect(assignedHref).toBeNull();
    expect(replay).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalledTimes(1);

    // Inside the wait: the refusal is answered locally, nothing is sent.
    await vi.advanceTimersByTimeAsync(30_000);
    await handleResponseError(failure(401, '/api/messages/threads')).catch(() => undefined);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(logout).not.toHaveBeenCalled();

    // After it: renewal is tried again, and its success replays the request.
    await vi.advanceTimersByTimeAsync(30_000);
    refresh.mockResolvedValue({ data: { success: true } });
    await expect(handleResponseError(failure(401, '/api/messages/threads'))).resolves.toEqual({
      data: 'replayed',
    });
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(logout).not.toHaveBeenCalled();
  });

  it('control: a renewal refused because the session is over still signs out', async () => {
    vi.spyOn(axios, 'post').mockRejectedValue(rejection(401));
    // Earlier tests' sign-outs replace the store state, so this can be a spy that already counted.
    const logout = vi.spyOn(useAuthStore.getState(), 'logout');
    logout.mockClear();
    await handleResponseError(failure(401, '/api/messages/threads')).catch(() => undefined);
    expect(logout).toHaveBeenCalled();
    expect(assignedHref).toBe('/login?next=%2Fthreads');
  });

  it('waits at most a minute, even when the server names its whole window', async () => {
    vi.useFakeTimers();
    vi.spyOn(axios, 'post').mockRejectedValue(refused(900));
    await ensureFreshSession().catch(() => undefined);
    expect(refreshRetryInMs()).toBe(60_000);
  });

  it('waits a minute when the server names no wait', async () => {
    vi.useFakeTimers();
    const noWait = refused(0);
    vi.spyOn(axios, 'post').mockRejectedValue(noWait);
    await ensureFreshSession().catch(() => undefined);
    expect(refreshRetryInMs()).toBe(60_000);
  });

  it('the WebSocket reconnects after the wait instead of signing out', async () => {
    vi.useFakeTimers();
    vi.spyOn(axios, 'post').mockRejectedValue(refused(30));
    const error = await ensureFreshSession().catch((err: unknown) => err);
    const retry = vi.fn();
    const endSession = vi.fn();

    expect(afterRefusedRenewal(error, { retry, endSession })).toBe('retry');
    await vi.advanceTimersByTimeAsync(29_999);
    expect(retry).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(retry).toHaveBeenCalledTimes(1);
    expect(endSession).not.toHaveBeenCalled();
  });

  it('control: the WebSocket still ends a session whose renewal was refused outright', () => {
    const retry = vi.fn();
    const endSession = vi.fn();
    expect(afterRefusedRenewal(rejection(401), { retry, endSession })).toBe('ended');
    expect(endSession).toHaveBeenCalledTimes(1);
    expect(retry).not.toHaveBeenCalled();
  });
});

describe('a 409 whose renewal answer was lost (reload, tab closed, laptop asleep)', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    resetRefreshRefusal();
  });
  const failedRequest = () => handleResponseError(failure(401, '/api/messages/threads'));

  it('no login here: waits past the server’s minute, renews, and stays signed in', async () => {
    const from = Date.now();
    const refresh = vi
      .spyOn(axios, 'post')
      .mockImplementation(() =>
        Date.now() - from < 60_000
          ? Promise.reject(rejection(409))
          : Promise.resolve({ data: { data: { expiresIn: '15m' } } })
      );
    vi.spyOn(axios, 'get').mockRejectedValue(rejection(401));
    vi.spyOn(apiClient, 'request').mockResolvedValue({ data: 'ok' });
    const logout = vi.spyOn(useAuthStore.getState(), 'logout');
    logout.mockClear();
    const renewed = vi.fn();
    const stop = onSessionRenewed(renewed);
    const answer = failedRequest();
    await vi.advanceTimersByTimeAsync(50_000);
    // Not believed: no fresh token is noted while there is none.
    expect(renewed).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(20_000);
    await expect(answer).resolves.toEqual({ data: 'ok' });
    stop();
    expect(logout).not.toHaveBeenCalled();
    expect(refresh.mock.calls.length).toBeLessThanOrEqual(6);
  });

  it('another tab’s new login arrives during the wait: taken at the next look', async () => {
    vi.spyOn(axios, 'post').mockRejectedValue(rejection(409));
    vi.spyOn(axios, 'get').mockRejectedValueOnce(rejection(401)).mockResolvedValue({ data: {} });
    const renewal = ensureFreshSession();
    await vi.advanceTimersByTimeAsync(2_100);
    await expect(renewal).resolves.toBeUndefined();
  });

  it('never a login, past every wait: only then signed out', async () => {
    vi.spyOn(axios, 'post').mockRejectedValue(rejection(409));
    vi.spyOn(axios, 'get').mockRejectedValue(rejection(401));
    const logout = vi.spyOn(useAuthStore.getState(), 'logout');
    logout.mockClear();
    const answer = failedRequest().catch(() => undefined);
    await vi.advanceTimersByTimeAsync(65_000);
    expect(logout).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(10_000);
    await answer;
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it('the login check got no answer: not signed out', async () => {
    vi.spyOn(axios, 'post').mockRejectedValue(rejection(409));
    vi.spyOn(axios, 'get').mockRejectedValue(new Error('Network Error'));
    const logout = vi.spyOn(useAuthStore.getState(), 'logout');
    logout.mockClear();
    await failedRequest().catch(() => undefined);
    expect(logout).not.toHaveBeenCalled();
  });

  it('a server that is down is asked less and less, at most every 30 s', async () => {
    const refresh = vi.spyOn(axios, 'post').mockRejectedValue(rejection(503));
    for (let second = 0; second < 60; second++) {
      await ensureFreshSession().catch(() => undefined);
      await vi.advanceTimersByTimeAsync(1_000);
    }
    expect(refresh.mock.calls.length).toBeLessThanOrEqual(6);
    expect(refreshRetryInMs()).toBeLessThanOrEqual(30_000);
  });

  it('a renewal that hangs is given up', async () => {
    const refresh = vi.spyOn(axios, 'post').mockResolvedValue({ data: {} });
    await ensureFreshSession();
    expect(refresh.mock.calls[0][2]).toMatchObject({ timeout: 30_000 });
  });
});

describe('the drafts when the session ends', () => {
  const draft = unsentDraftKey(1, 7, 'thread:5') as string;
  beforeEach(() => writeUnsentDraft(draft, 'typed'));
  // A revoked login blocks writes until the next sign-in; tests after these start signed in.
  afterEach(() => {
    localStorage.removeItem('odly:unsent-draft-login-revoked:v1');
    localStorage.removeItem('odly:unsent-draft-signed-in:v1');
    resetUnsentDraftPruneForTests();
    vi.useRealTimers();
  });
  const endedBy = (code: string) => {
    vi.spyOn(axios, 'post').mockRejectedValue(rejection(401));
    const failed = failure(401, '/api/messages/threads') as { response: { data: unknown } };
    failed.response.data = { success: false, code, error: 'x' };
    return handleResponseError(failed).catch(() => undefined);
  };

  it('expired: kept (for 24 hours)', async () => {
    await endedBy('AUTH_TOKEN_EXPIRED');
    expect(readUnsentDraft(draft)).toBe('typed');
  });

  it('revoked (password change, signed out everywhere, account removed): removed', async () => {
    await endedBy('AUTH_SESSION_REVOKED');
    expect(readUnsentDraft(draft)).toBeNull();
  });

  const revokedAnswer = () =>
    Object.assign(rejection(401), {
      response: { status: 401, data: { success: false, code: 'AUTH_SESSION_REVOKED' } },
    });
  const plainRequest401 = () => handleResponseError(failure(401, '/api/messages/threads'));

  it('the RENEWAL says revoked (the request only said expired): removed', async () => {
    vi.spyOn(axios, 'post').mockRejectedValue(revokedAnswer());
    await plainRequest401().catch(() => undefined);
    expect(readUnsentDraft(draft)).toBeNull();
    expect(assignedHref).toBe('/login?next=%2Fthreads');
  });

  it('control: the renewal answers a plain 401 (expired, unknown): kept', async () => {
    vi.spyOn(axios, 'post').mockRejectedValue(rejection(401));
    await plainRequest401().catch(() => undefined);
    expect(readUnsentDraft(draft)).toBe('typed');
  });

  it('control: the request said revoked but the renewal works: kept, nobody signed out', async () => {
    vi.spyOn(axios, 'post').mockResolvedValue({ data: {} });
    vi.spyOn(apiClient, 'request').mockResolvedValue({ data: 'ok' });
    const failed = failure(401, '/api/messages/threads', {
      success: false,
      code: 'AUTH_SESSION_REVOKED',
    });
    await expect(handleResponseError(failed)).resolves.toEqual({ data: 'ok' });
    expect(readUnsentDraft(draft)).toBe('typed');
  });

  it('a second tab: the mark another tab left refuses its writes, and its own 401 brings nothing back', async () => {
    // What the first tab leaves in the storage both tabs share; nothing in this tab's memory.
    localStorage.setItem('odly:unsent-draft-login-revoked:v1', String(Date.now()));
    writeUnsentDraft(draft, 'typed after, in this tab'); // its editor's last keystrokes
    expect(readUnsentDraft(draft)).toBe('typed'); // the older copy: the first tab removes it
    vi.spyOn(axios, 'post').mockRejectedValue(rejection(401));
    await plainRequest401().catch(() => undefined);
    expect(readUnsentDraft(draft)).toBe('typed');
  });

  it('the first tab leaves that mark for the others', async () => {
    vi.spyOn(axios, 'post').mockRejectedValue(revokedAnswer());
    await ensureFreshSession().catch(() => undefined);
    expect(localStorage.getItem('odly:unsent-draft-login-revoked:v1')).not.toBeNull();
  });

  it('the mark cannot be stored: this tab still refuses writes', async () => {
    const blocked = vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
      throw new Error('QuotaExceededError');
    });
    vi.spyOn(axios, 'post').mockRejectedValue(revokedAnswer());
    await ensureFreshSession().catch(() => undefined);
    blocked.mockRestore();
    expect(localStorage.getItem('odly:unsent-draft-login-revoked:v1')).toBeNull();
    writeUnsentDraft(draft, 'typed after');
    expect(readUnsentDraft(draft)).toBeNull();
  });

  it('the clock’s renewal says revoked: the person is signed out, not left typing into nothing', async () => {
    const logout = vi.spyOn(useAuthStore.getState(), 'logout');
    logout.mockClear();
    vi.spyOn(axios, 'post').mockRejectedValue(revokedAnswer());
    await ensureFreshSession().catch(() => undefined);
    expect(logout).toHaveBeenCalled();
    expect(assignedHref).toBe('/login?next=%2Fthreads');
  });

  it('THE RACE: a stale renewal answers revoked after someone signed in again: nothing touched', async () => {
    let answer: (error: unknown) => void = () => undefined;
    vi.spyOn(axios, 'post').mockReturnValue(
      new Promise((_resolve, reject) => {
        answer = reject;
      })
    );
    const logout = vi.spyOn(useAuthStore.getState(), 'logout');
    const stale = plainRequest401().catch(() => undefined);
    await Promise.resolve();
    vi.setSystemTime(Date.now() + 1_000);
    // Another tab signs in while the old cookie's renewal is out.
    useAuthStore.getState().login(null, { id: 1, email: 'a@example.com' } as never);
    logout.mockClear();
    answer(revokedAnswer());
    await stale;
    expect(localStorage.getItem('odly:unsent-draft-login-revoked:v1')).toBeNull();
    expect(readUnsentDraft(draft)).toBe('typed');
    writeUnsentDraft(draft, 'still saved');
    expect(readUnsentDraft(draft)).toBe('still saved');
    expect(logout).not.toHaveBeenCalled();
    expect(assignedHref).toBeNull();
  });

  it('the 409 path: a login check that says revoked ends it at once, drafts removed', async () => {
    vi.useFakeTimers();
    const refresh = vi.spyOn(axios, 'post').mockRejectedValue(rejection(409));
    vi.spyOn(axios, 'get').mockRejectedValue(revokedAnswer());
    const answer = plainRequest401().catch(() => undefined);
    await vi.advanceTimersByTimeAsync(100);
    await answer;
    vi.useRealTimers();
    expect(refresh).toHaveBeenCalledTimes(1); // no minute of retries
    expect(readUnsentDraft(draft)).toBeNull();
  });

  it('the 409 path: a later renewal that says revoked, drafts removed', async () => {
    vi.useFakeTimers();
    vi.spyOn(axios, 'post')
      .mockRejectedValueOnce(rejection(409))
      .mockRejectedValue(revokedAnswer());
    vi.spyOn(axios, 'get').mockRejectedValue(rejection(401));
    const answer = plainRequest401().catch(() => undefined);
    await vi.advanceTimersByTimeAsync(3_000);
    await answer;
    vi.useRealTimers();
    expect(readUnsentDraft(draft)).toBeNull();
  });

  it('the sign-in screen after it: nothing shown; the next sign-in writes drafts again', async () => {
    vi.spyOn(axios, 'post').mockRejectedValue(revokedAnswer());
    await plainRequest401().catch(() => undefined);
    expect(readUnsentDraft(draft)).toBeNull();
    useAuthStore.getState().login(null, { id: 1, email: 'a@example.com' } as never);
    writeUnsentDraft(draft, 'new words');
    expect(readUnsentDraft(draft)).toBe('new words');
  });

  it('the socket ends the session: kept, and counted from now', () => {
    endSessionAndRedirect();
    expect(readUnsentDraft(draft)).toBe('typed');
    expect(localStorage.getItem('odly:unsent-draft-login-ended:v1')).not.toBeNull();
  });
});
