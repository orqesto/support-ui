/** Automatic sign-out: off without the server's number; by the clock, over all tabs, never late. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const post = vi.fn((_url: string) => Promise.resolve({}));
vi.mock('@/lib/api-client', () => ({ apiClient: { post: (url: string) => post(url) } }));

const { setIdleSignOutMinutes, signOutAtSnapshot, startIdleSignOut, stopIdleSignOut } =
  await import('../idleSignOut');
const { startUserIdleWatch, stopUserIdleWatch } = await import('../userIdle');
const { useAuthStore } = await import('@/stores/authStore');

const MINUTE = 60_000;
const INPUT_KEY = 'session.lastInputAt';
const LIMIT_KEY = 'session.idleMinutes';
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
    expect(post.mock.calls).toEqual([['/api/auth/logout']]);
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

  it('within the limit: goes on', async () => {
    reopenAfter(10);
    await vi.advanceTimersByTimeAsync(14 * MINUTE - 1000);
    expect(signedIn()).toBe(true);
  });
});
