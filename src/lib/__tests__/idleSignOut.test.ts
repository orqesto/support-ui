/** Automatic sign-out: off without the server's number; by the clock, over all tabs, never late. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const post = vi.fn((_url: string) => Promise.resolve({}));
const get = vi.fn((_url: string): Promise<unknown> => Promise.resolve({ data: { data: [] } }));
type BeforeRequest = (config: { url?: string }) => Promise<{ url?: string }>;
const beforeRequest: BeforeRequest[] = [];
vi.mock('@/lib/api-client', () => ({
  apiClient: {
    post: (url: string) => post(url),
    get: (url: string) => get(url),
    interceptors: {
      request: {
        use: (handler: BeforeRequest) => beforeRequest.push(handler) - 1,
        eject: (id: number) => beforeRequest.splice(id, 1),
      },
    },
  },
}));

const {
  setIdleSignOutMinutes,
  signOutAtSnapshot,
  startIdleSignOut,
  stopIdleSignOut,
  whenIdleSignOutDecided,
} = await import('../idleSignOut');
const { startUserIdleWatch, stopUserIdleWatch } = await import('../userIdle');
const { forgetDraftsOfRevokedLogin } = await import('@/lib/unsentDrafts');
const { useAuthStore } = await import('@/stores/authStore');

const MINUTE = 60_000;
const INPUT_KEY = 'session.lastInputAt';
const LIMIT_KEY = 'session.idleMinutes';
const PENDING_KEY = 'session.signOutPending';
const press = () => window.dispatchEvent(new Event('keydown'));
const signedIn = () => useAuthStore.getState().isAuthenticated;
/** Another tab writes: this tab hears a `storage` event. */
const otherTabInput = () => {
  localStorage.setItem(INPUT_KEY, String(Date.now()));
  window.dispatchEvent(new StorageEvent('storage', { key: INPUT_KEY }));
};

const realLocation = window.location;
let wentTo: string | null;

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'],
  });
  localStorage.clear();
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

describe('a server without a limit', () => {
  it.each([undefined, null, 0, '15', 4, 15.5, 5000])(
    '%p ⇒ nothing is stored or done',
    async (sent) => {
      startIdleSignOut();
      setIdleSignOutMinutes(sent);
      press();
      await vi.advanceTimersByTimeAsync(48 * 60 * MINUTE);
      expect(signedIn()).toBe(true);
      expect(post).not.toHaveBeenCalled();
      expect(localStorage.getItem(INPUT_KEY)).toBeNull();
      expect(localStorage.getItem(LIMIT_KEY)).toBeNull();
    }
  );

  it('a limit switched off on the server stops at the next answer', async () => {
    startIdleSignOut();
    setIdleSignOutMinutes(15);
    setIdleSignOutMinutes(null);
    await vi.advanceTimersByTimeAsync(60 * MINUTE);
    expect(signedIn()).toBe(true);
  });
});

describe('with a limit of 15 minutes', () => {
  beforeEach(() => {
    startIdleSignOut();
    setIdleSignOutMinutes(15);
  });

  it('warns for the last minute, then ends the session on the server and leaves the page', async () => {
    await vi.advanceTimersByTimeAsync(14 * MINUTE - 1000);
    expect(signOutAtSnapshot()).toBeNull();
    await vi.advanceTimersByTimeAsync(2000);
    expect(signOutAtSnapshot()).not.toBeNull();
    expect(signedIn()).toBe(true);
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(signedIn()).toBe(false);
    expect(post.mock.calls).toEqual([['/api/auth/refresh/end']]);
    expect(wentTo).toBe('/login?next=%2Ftickets%2F7&reason=idle');
  });

  it('any input during the warning closes it and starts the time again', async () => {
    await vi.advanceTimersByTimeAsync(14.5 * MINUTE);
    press();
    expect(signOutAtSnapshot()).toBeNull();
    await vi.advanceTimersByTimeAsync(13.9 * MINUTE);
    expect(signedIn()).toBe(true);
    await vi.advanceTimersByTimeAsync(1.2 * MINUTE);
    expect(signedIn()).toBe(false);
  });

  it('somebody who keeps working is never signed out nor warned', async () => {
    for (let turn = 0; turn < 40; turn += 1) {
      await vi.advanceTimersByTimeAsync(5 * MINUTE);
      press();
      expect(signOutAtSnapshot()).toBeNull();
    }
    expect(signedIn()).toBe(true);
  });

  it('work in ANOTHER tab counts, also while this one shows the warning', async () => {
    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    otherTabInput();
    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    expect(signedIn()).toBe(true);
    await vi.advanceTimersByTimeAsync(4.5 * MINUTE);
    expect(signOutAtSnapshot()).not.toBeNull();
    otherTabInput();
    expect(signOutAtSnapshot()).toBeNull();
    await vi.advanceTimersByTimeAsync(13 * MINUTE);
    expect(signedIn()).toBe(true);
  });

  it('a laptop that slept past the limit: the first input signs out, it does not revive', async () => {
    // No timer ran, only the clock moved.
    vi.setSystemTime(Date.now() + 40 * MINUTE);
    press();
    expect(signedIn()).toBe(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(wentTo).toContain('reason=idle');
  });

  it('no network: the screen is closed at once and the page leaves after 3 seconds', async () => {
    post.mockReturnValue(new Promise(() => {}));
    await vi.advanceTimersByTimeAsync(15 * MINUTE);
    expect(signedIn()).toBe(false);
    expect(wentTo).toBeNull();
    await vi.advanceTimersByTimeAsync(3000);
    expect(wentTo).not.toBeNull();
  });

  it('signed out by hand: no warning and no second sign-out', async () => {
    useAuthStore.getState().logout();
    await vi.advanceTimersByTimeAsync(60 * MINUTE);
    expect(signOutAtSnapshot()).toBeNull();
    expect(post).not.toHaveBeenCalled();
  });

  it('a new sign-in starts its own time', async () => {
    useAuthStore.setState({ user: null, isAuthenticated: false });
    await vi.advanceTimersByTimeAsync(60 * MINUTE);
    press();
    useAuthStore.setState({ user: { id: 1 } as never, isAuthenticated: true });
    await vi.advanceTimersByTimeAsync(13 * MINUTE);
    expect(signedIn()).toBe(true);
  });
});

describe('the edges a review found', () => {
  it('a computer that wakes with nobody at it signs out within 30 seconds', async () => {
    startIdleSignOut();
    setIdleSignOutMinutes(15);
    vi.setSystemTime(Date.now() + 40 * MINUTE);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(signedIn()).toBe(false);
  });

  it('the key that answers the warning does nothing else on the page', async () => {
    startIdleSignOut();
    setIdleSignOutMinutes(15);
    const onPage = vi.fn();
    document.addEventListener('keydown', onPage);
    const escape = () =>
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await vi.advanceTimersByTimeAsync(14.5 * MINUTE);
    escape();
    expect(signOutAtSnapshot()).toBeNull();
    expect(onPage).not.toHaveBeenCalled();
    escape();
    expect(onPage).toHaveBeenCalledTimes(1);
    document.removeEventListener('keydown', onPage);
  });

  it('a tab opened before the server had a limit learns it from another tab', () => {
    startIdleSignOut();
    localStorage.setItem(LIMIT_KEY, '15');
    window.dispatchEvent(new StorageEvent('storage', { key: LIMIT_KEY, newValue: '15' }));
    localStorage.removeItem(INPUT_KEY);
    vi.setSystemTime(Date.now() + 6_000);
    press();
    expect(localStorage.getItem(INPUT_KEY)).toBe(String(Date.now()));
  });

  it('a clock set back does not keep the working tab silent', () => {
    startIdleSignOut();
    setIdleSignOutMinutes(15);
    vi.setSystemTime(Date.now() - 60 * MINUTE);
    press();
    expect(localStorage.getItem(INPUT_KEY)).toBe(String(Date.now()));
  });

  it('a sign-out the server did not hear is sent again when the connection is back', async () => {
    startIdleSignOut();
    setIdleSignOutMinutes(15);
    post.mockRejectedValueOnce(new Error('offline'));
    await vi.advanceTimersByTimeAsync(16 * MINUTE);
    expect(localStorage.getItem(PENDING_KEY)).toBe('1');
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(0);
    expect(post).toHaveBeenCalledTimes(2);
    expect(localStorage.getItem(PENDING_KEY)).toBeNull();
  });

  it('another tab hearing "revoked" for this sign-out does not delete the unsent text', async () => {
    startIdleSignOut();
    setIdleSignOutMinutes(15);
    await vi.advanceTimersByTimeAsync(15 * MINUTE);
    expect(forgetDraftsOfRevokedLogin(Date.now())).toBe(false);
    vi.setSystemTime(Date.now() + 5 * MINUTE);
    expect(forgetDraftsOfRevokedLogin(Date.now())).toBe(true);
  });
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
    }
  );

  it.each([
    ['no answer', () => get.mockRejectedValue(new Error('offline'))],
    ['an older server', () => get.mockResolvedValue({ data: { data: [{ isCurrent: true }] } })],
  ])('the single sign-on address and %s: signed out', async (_name, arrange) => {
    arrange();
    expect(await backFromSso(20)).toBe(false);
    expect(signedIn()).toBe(false);
  });

  it('CONTROL: back from single sign-on within the limit asks nothing', async () => {
    expect(await backFromSso(10)).toBe(true);
    expect(get).not.toHaveBeenCalled();
    expect(signedIn()).toBe(true);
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

describe('a page that outlives its sign-out', () => {
  const signOutByIdle = async () => {
    startIdleSignOut();
    setIdleSignOutMinutes(15);
    await vi.advanceTimersByTimeAsync(16 * MINUTE);
    expect(signedIn()).toBe(false);
  };

  it('a sign-in on it ("Stay" on the leave question) is under the limit again', async () => {
    await signOutByIdle();
    post.mockClear();
    useAuthStore.setState({ user: { id: 1 } as never, isAuthenticated: true });
    await vi.advanceTimersByTimeAsync(14 * MINUTE + 1000);
    expect(signOutAtSnapshot()).not.toBeNull();
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(signedIn()).toBe(false);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('brought back by the browser (Back): loaded again from nothing', async () => {
    await signOutByIdle();
    wentTo = null;
    const shown = new Event('pageshow');
    Object.defineProperty(shown, 'persisted', { value: true });
    window.dispatchEvent(shown);
    expect(wentTo).toBe('reload');
  });

  it('CONTROL: a page that was never signed out is not loaded again', () => {
    startIdleSignOut();
    setIdleSignOutMinutes(15);
    const shown = new Event('pageshow');
    Object.defineProperty(shown, 'persisted', { value: true });
    window.dispatchEvent(shown);
    expect(wentTo).toBeNull();
  });
});

describe('a sign-in while the sign-out is still on its way to the server', () => {
  const before = (url: string) => {
    let passed = false;
    void beforeRequest[0]({ url }).then(() => {
      passed = true;
    });
    return () => passed;
  };

  it('waits for the answer, so that it cannot delete the new cookies', async () => {
    startIdleSignOut();
    setIdleSignOutMinutes(15);
    let answer: () => void = () => undefined;
    post.mockReturnValue(new Promise((resolve) => (answer = () => resolve({}))));
    await vi.advanceTimersByTimeAsync(15 * MINUTE);
    const signIn = before('/api/auth/login');
    const other = before('/api/health/version');
    const end = before('/api/auth/refresh/end');
    await vi.advanceTimersByTimeAsync(1000);
    expect([signIn(), other(), end()]).toEqual([false, true, true]);
    answer();
    await vi.advanceTimersByTimeAsync(0);
    expect(signIn()).toBe(true);
  });

  it('… but not for ever: three seconds', async () => {
    startIdleSignOut();
    setIdleSignOutMinutes(15);
    post.mockReturnValue(new Promise(() => {}));
    await vi.advanceTimersByTimeAsync(15 * MINUTE);
    const signIn = before('/api/auth/login');
    await vi.advanceTimersByTimeAsync(2900);
    expect(signIn()).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    expect(signIn()).toBe(true);
  });

  it('CONTROL: with no sign-out on its way nothing waits', async () => {
    startIdleSignOut();
    setIdleSignOutMinutes(15);
    const signIn = before('/api/auth/login');
    await vi.advanceTimersByTimeAsync(0);
    expect(signIn()).toBe(true);
  });
});
