/** Automatic sign-out: off without the server's number; by the clock, over all tabs, never late. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const post = vi.fn((_url: string) => Promise.resolve({}));
vi.mock('@/lib/api-client', () => ({ apiClient: { post: (url: string) => post(url) } }));

const { setIdleSignOutMinutes, signOutAtSnapshot, startIdleSignOut, stopIdleSignOut } =
  await import('../idleSignOut');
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

  it.each([
    [20, false],
    [31, true],
  ])(
    'back from single sign-on %i minutes after the last input ⇒ stays signed in: %p',
    (minutes, stays) => {
      window.location.pathname = '/sso/callback';
      reopenAfter(minutes);
      expect(signedIn()).toBe(stays);
    }
  );

  it('within the limit: goes on', async () => {
    reopenAfter(10);
    await vi.advanceTimersByTimeAsync(14 * MINUTE - 1000);
    expect(signedIn()).toBe(true);
  });
});
