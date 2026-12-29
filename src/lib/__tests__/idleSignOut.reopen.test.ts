/**
 * Automatic sign-out, when the app is opened again: past the limit, within it, and on the way back
 * from single sign-on, where only the server knows whether the session found is a new sign-in.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const post = vi.fn((_url: string) => Promise.resolve({}));
const get = vi.fn((_url: string): Promise<unknown> => Promise.resolve({ data: { data: [] } }));
/** The way each sign-out request can be dropped, in the order they were sent. */
const dropped: AbortSignal[] = [];
vi.mock('@/lib/api-client', () => ({
  apiClient: {
    post: (url: string, _body?: unknown, options?: { signal?: AbortSignal }) => {
      if (options?.signal) dropped.push(options.signal);
      return post(url);
    },
    get: (url: string) => get(url),
  },
}));

const { signOutAtSnapshot, startIdleSignOut, stopIdleSignOut, whenIdleSignOutDecided } =
  await import('../idleSignOut');
const { startUserIdleWatch, stopUserIdleWatch } = await import('../userIdle');
const { useAuthStore } = await import('@/stores/authStore');

const MINUTE = 60_000;
const INPUT_KEY = 'session.lastInputAt';
const LIMIT_KEY = 'session.idleMinutes';
const PENDING_KEY = 'session.signOutPending';
const press = () => window.dispatchEvent(new Event('keydown'));
const signedIn = () => useAuthStore.getState().isAuthenticated;

const realLocation = window.location;
let wentTo: string | null;

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'],
  });
  localStorage.clear();
  dropped.length = 0;
  post.mockReset().mockResolvedValue({});
  get.mockReset().mockResolvedValue({ data: { data: [] } });
  wentTo = null;
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: {
      pathname: '/tickets/7',
      search: '',
      hash: '',
      set href(to: string) {
        wentTo = to;
      },
      reload: () => {
        wentTo = 'reload';
      },
    },
  });
  useAuthStore.setState({
    user: { id: 1, email: 'a@example.test' } as never,
    isAuthenticated: true,
  });
  startUserIdleWatch();
});
afterEach(() => {
  stopIdleSignOut();
  stopUserIdleWatch();
  useAuthStore.setState({ user: null, isAuthenticated: false });
  Object.defineProperty(window, 'location', { configurable: true, value: realLocation });
  localStorage.clear();
  vi.useRealTimers();
});

describe('opening the app again', () => {
  const reopenAfter = (minutes: number) => {
    localStorage.setItem(LIMIT_KEY, '15');
    localStorage.setItem(INPUT_KEY, String(Date.now() - minutes * MINUTE));
    startIdleSignOut();
  };

  it('past the limit: signed out before the first render', () => {
    reopenAfter(20);
    expect(signedIn()).toBe(false);
  });

  /** What the server says of the session the cookies belong to. */
  const sessionBegan = (minutesAgo: number) =>
    get.mockResolvedValue({
      data: {
        data: [
          { isCurrent: false, signedInAgoMs: 0 },
          { isCurrent: true, signedInAgoMs: minutesAgo * MINUTE },
        ],
      },
    });
  const backFromSso = async (quietMinutes: number) => {
    window.location.pathname = '/sso/callback';
    reopenAfter(quietMinutes);
    let shown = false;
    void whenIdleSignOutDecided().then(() => {
      shown = true;
    });
    await vi.advanceTimersByTimeAsync(0);
    return shown;
  };

  it.each([20, 31, 600])(
    'back from single sign-on %i minutes after the last input, signed in a moment ago: goes on',
    async (minutes) => {
      sessionBegan(0);
      expect(await backFromSso(minutes)).toBe(true);
      expect(get.mock.calls).toEqual([['/api/auth/sessions']]);
      expect(signedIn()).toBe(true);
      // … with the whole limit ahead, counted from now.
      await vi.advanceTimersByTimeAsync(14 * MINUTE - 1000);
      expect(signedIn()).toBe(true);
      await vi.advanceTimersByTimeAsync(MINUTE + 1000);
      expect(signedIn()).toBe(false);
    }
  );

  it.each([
    ['the old session, however long ago the last input was', 45, 50],
    ['a session that began with the last input', 20, 20],
  ])(
    'the single sign-on address with %s: signed out, nothing shown',
    async (_name, quiet, began) => {
      sessionBegan(began);
      expect(await backFromSso(quiet)).toBe(false);
      expect(signedIn()).toBe(false);
      expect(post.mock.calls).toEqual([['/api/auth/refresh/end']]);
      // To the plain sign-in page: sent back to this address after the next sign-in, the page
      // (already on screen then) waited for ever.
      await vi.advanceTimersByTimeAsync(0);
      expect(wentTo).toBe('/login?reason=idle');
    }
  );

  describe('a sign-out the server never heard of (no network), then the single sign-on address', () => {
    /** Signed out here `signedOutAgo` minutes ago; the old cookies are still in the browser. */
    const openSsoAddress = async (signedOutAgo: number, limit: string | null = '15') => {
      useAuthStore.setState({ user: null, isAuthenticated: false });
      if (limit) localStorage.setItem(LIMIT_KEY, limit);
      localStorage.setItem(PENDING_KEY, String(Date.now() - signedOutAgo * MINUTE));
      window.location.pathname = '/sso/callback';
      startIdleSignOut();
      let shown = false;
      void whenIdleSignOutDecided().then(() => {
        shown = true;
      });
      await vi.advanceTimersByTimeAsync(0);
      return shown;
    };

    it.each([
      ['with the limit still known', '15'],
      ['with the limit gone from this browser', null],
    ])(
      'the old session does not come back (%s): it is ended, nothing is shown',
      async (_name, limit) => {
        sessionBegan(50);
        expect(await openSsoAddress(5, limit)).toBe(false);
        expect(get.mock.calls).toEqual([['/api/auth/sessions']]);
        expect(post.mock.calls).toEqual([['/api/auth/refresh/end']]);
        expect(localStorage.getItem(PENDING_KEY)).toBeNull();
        expect(wentTo).toBe('/login?reason=idle');
      }
    );

    it('a server from before the feature keeps no mark alive: its session goes on and the mark goes', async () => {
      get.mockResolvedValue({ data: { data: [{ isCurrent: true }] } });
      expect(await openSsoAddress(5)).toBe(true);
      expect(localStorage.getItem(PENDING_KEY)).toBeNull();
      expect(post).not.toHaveBeenCalled();
    });

    it('no answer about the session: not shown either', async () => {
      get.mockRejectedValue(new Error('offline'));
      expect(await openSsoAddress(5)).toBe(false);
    });

    it('a sign-in made since, at the identity provider: goes on, and nothing is ended', async () => {
      sessionBegan(1);
      expect(await openSsoAddress(5)).toBe(true);
      expect(post).not.toHaveBeenCalled();
      expect(localStorage.getItem(PENDING_KEY)).toBeNull();
    });

    it('the connection coming back while that is asked does not end the session found', async () => {
      get.mockReturnValue(new Promise(() => undefined));
      expect(await openSsoAddress(5)).toBe(false);
      window.dispatchEvent(new Event('online'));
      await vi.advanceTimersByTimeAsync(0);
      expect(post).not.toHaveBeenCalled();
    });

    it('CONTROL: with no sign-out pending the single sign-on return asks nothing', async () => {
      useAuthStore.setState({ user: null, isAuthenticated: false });
      window.location.pathname = '/sso/callback';
      startIdleSignOut();
      let shown = false;
      void whenIdleSignOutDecided().then(() => {
        shown = true;
      });
      await vi.advanceTimersByTimeAsync(0);
      expect(shown).toBe(true);
      expect(get).not.toHaveBeenCalled();
    });
  });

  it.each([
    ['no answer', () => get.mockRejectedValue(new Error('offline'))],
    [
      'an answer that names no current session',
      () => get.mockResolvedValue({ data: { data: [] } }),
    ],
    [
      'a time that is no number',
      () => get.mockResolvedValue({ data: { data: [{ isCurrent: true, signedInAgoMs: 'now' }] } }),
    ],
    [
      'a list that is not one of sessions',
      () =>
        get.mockResolvedValue({ data: { data: [null, { isCurrent: true, signedInAgoMs: 0 }] } }),
    ],
  ])('the single sign-on address and %s: signed out', async (_name, arrange) => {
    arrange();
    expect(await backFromSso(20)).toBe(false);
    expect(signedIn()).toBe(false);
  });

  it('a server from before the feature (it names the session, not when it began): single sign-on is not locked out', async () => {
    // A rollback: this browser still holds the limit, the server has none to keep. Refused, every
    // single sign-on ended here until the limit was forgotten.
    get.mockResolvedValue({ data: { data: [{ isCurrent: true }] } });
    expect(await backFromSso(20)).toBe(true);
    expect(signedIn()).toBe(true);
    expect(post).not.toHaveBeenCalled();
  });

  it('a session that began after the last input but longer ago than the limit is not new: nobody used it since', async () => {
    // Signed in by single sign-on 40 minutes ago in a browser that still held a login (so the
    // tabs were told nothing), never touched, and the address opened again now.
    sessionBegan(40);
    expect(await backFromSso(60)).toBe(false);
    expect(signedIn()).toBe(false);
  });

  it.each([
    '/sso/callback/',
    '/SSO/Callback',
    '/Sso/callback//',
    '/sso/c%61llback',
    '/%73so/Callback/',
  ])('the router shows the same page at %s: decided the same way', async (path) => {
    const at = async (began: number) => {
      sessionBegan(began);
      window.location.pathname = path;
      reopenAfter(20);
      let shown = false;
      void whenIdleSignOutDecided().then(() => {
        shown = true;
      });
      await vi.advanceTimersByTimeAsync(0);
      return shown;
    };
    // A sign-in made a moment ago goes on …
    expect(await at(0)).toBe(true);
    expect(signedIn()).toBe(true);
    stopIdleSignOut();
    // … the old session is ended, and the sign-in page is not told to come back here.
    expect(await at(50)).toBe(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(wentTo).toBe('/login?reason=idle');
  });

  it('CONTROL: back from single sign-on within the limit asks nothing', async () => {
    expect(await backFromSso(10)).toBe(true);
    expect(get).not.toHaveBeenCalled();
    expect(signedIn()).toBe(true);
  });

  it.each(['/Login', '/login/', '/TRACK/abc', '/tr%61ck/abc'])(
    'signed out at %s (a page that needs no sign-in, as the router matches it): the page stays',
    async (path) => {
      window.location.pathname = path;
      reopenAfter(20);
      expect(signedIn()).toBe(false);
      await vi.advanceTimersByTimeAsync(5000);
      expect(wentTo).toBeNull();
    }
  );

  it('CONTROL: signed out on a page of the app: sent to the sign-in page', async () => {
    reopenAfter(20);
    await vi.advanceTimersByTimeAsync(5000);
    expect(wentTo).toBe('/login?next=%2Ftickets%2F7&reason=idle');
  });

  it('a page that loads again is not somebody at the keyboard: the time goes on', async () => {
    reopenAfter(10);
    expect(localStorage.getItem(INPUT_KEY)).toBe(String(Date.now() - 10 * MINUTE));
    await vi.advanceTimersByTimeAsync(4 * MINUTE + 1000);
    expect(signOutAtSnapshot()).not.toBeNull();
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(signedIn()).toBe(false);
  });

  it('… and the first real input after the load starts the time again', async () => {
    reopenAfter(10);
    await vi.advanceTimersByTimeAsync(3 * MINUTE);
    press();
    await vi.advanceTimersByTimeAsync(14 * MINUTE - 1000);
    expect(signedIn()).toBe(true);
    expect(signOutAtSnapshot()).toBeNull();
  });

  it('nothing known of the last input (a first load): counted from the load', async () => {
    localStorage.setItem(LIMIT_KEY, '15');
    startIdleSignOut();
    expect(localStorage.getItem(INPUT_KEY)).toBe(String(Date.now()));
    await vi.advanceTimersByTimeAsync(14 * MINUTE - 1000);
    expect(signedIn()).toBe(true);
    await vi.advanceTimersByTimeAsync(MINUTE + 1000);
    expect(signedIn()).toBe(false);
  });

  it.each(['/reset-password', '/verify-email', '/login', '/track/acme/support/12'])(
    'past the limit on %s: the session ends and the page stays where it is',
    async (pathname) => {
      window.location.pathname = pathname;
      window.location.search = '?token=abc';
      reopenAfter(20);
      await vi.advanceTimersByTimeAsync(5000);
      expect(signedIn()).toBe(false);
      expect(post.mock.calls).toEqual([['/api/auth/refresh/end']]);
      expect(wentTo).toBeNull();
    }
  );

  it('within the limit: goes on', async () => {
    reopenAfter(10);
    await vi.advanceTimersByTimeAsync(4 * MINUTE - 1000);
    expect(signedIn()).toBe(true);
    expect(signOutAtSnapshot()).toBeNull();
  });
});
