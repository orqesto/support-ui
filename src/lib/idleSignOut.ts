/**
 * Automatic sign-out on a server that asks for it (`SESSION_IDLE_MINUTES`, sent as
 * `deployment.sessionIdleMinutes`): nobody used Odly for that long in ANY tab of this browser.
 * No number from the server — every other server — and nothing here runs.
 *
 * The limit and the last input are kept in localStorage: tabs share them, and a browser opened
 * again after the limit signs out before it shows anything. The server has its own, later bound
 * for a browser that never comes back (support-service, config/sessionLimits.ts).
 */
import { apiClient } from '@/lib/api-client';
import { loginPathFor } from '@/lib/postLoginRedirect';
import { msSinceInput, onUserInput } from '@/lib/userIdle';
import { useAuthStore } from '@/stores/authStore';

const LIMIT_KEY = 'session.idleMinutes';
const INPUT_KEY = 'session.lastInputAt';
const MINUTE_MS = 60_000;
/** The warning is up for the last minute. */
export const IDLE_WARNING_MS = MINUTE_MS;
/** Input is told to the other tabs this often at most. */
const TELL_TABS_EVERY_MS = 5_000;
/** How long the sign-out may wait for the server before the page leaves anyway. */
const SIGN_OUT_WAIT_MS = 3_000;

const read = (key: string): number | null => {
  try {
    const raw = window.localStorage.getItem(key);
    const value = raw === null ? NaN : Number(raw);
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
};

const write = (key: string, value: number | null): void => {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, String(value));
  } catch {
    // Storage blocked: this tab still counts by itself.
  }
};

/** Whole minutes in the range the server accepts; anything else is "no limit". */
const asLimit = (value: unknown): number | null =>
  typeof value === 'number' && Number.isInteger(value) && value >= 5 && value <= 1440
    ? value
    : null;

let limitMinutes: number | null = null;
let started = false;
let leaving = false;
let timer: ReturnType<typeof setTimeout> | null = null;
let toldTabsAt = 0;
let teardown: (() => void)[] = [];

/** When the sign-out comes, while the warning is up; null otherwise. */
let signOutAt: number | null = null;
const watchers = new Set<() => void>();
const setSignOutAt = (next: number | null): void => {
  if (signOutAt === next) return;
  signOutAt = next;
  watchers.forEach((watcher) => watcher());
};
export const signOutAtSnapshot = (): number | null => signOutAt;
export const onSignOutAtChange = (watcher: () => void): (() => void) => {
  watchers.add(watcher);
  return () => watchers.delete(watcher);
};

/** Quiet time by the time other tabs (or this one, before a reload) last wrote; null = unknown. */
const msSinceToldInput = (): number | null => {
  const at = read(INPUT_KEY);
  // A clock set back would give a time in the future: it says nothing.
  return at === null || at > Date.now() ? null : Date.now() - at;
};

const quietMs = (): number => Math.min(msSinceInput(), msSinceToldInput() ?? Infinity);

const tellTabs = (): void => {
  toldTabsAt = Date.now();
  write(INPUT_KEY, toldTabsAt);
};

const signOut = async (): Promise<void> => {
  if (leaving) return;
  leaving = true;
  stopTimer();
  setSignOutAt(null);
  const login = loginPathFor(window.location);
  // The screen first: it must not wait for the network. What was typed stays for the same person.
  useAuthStore.getState().logout({ keepDrafts: true });
  sessionStorage.clear();
  await Promise.race([
    apiClient.post('/api/auth/logout').catch(() => undefined),
    new Promise((resolve) => setTimeout(resolve, SIGN_OUT_WAIT_MS)),
  ]);
  // A full page load: nothing that was read stays in memory.
  window.location.href = `${login}${login.includes('?') ? '&' : '?'}reason=idle`;
};

const stopTimer = (): void => {
  if (timer !== null) clearTimeout(timer);
  timer = null;
};

/** Decide by the clocks: sign out, warn, or look again when the warning is due. */
const check = (): void => {
  stopTimer();
  if (leaving) return;
  if (limitMinutes === null || !useAuthStore.getState().isAuthenticated) {
    setSignOutAt(null);
    return;
  }
  const left = limitMinutes * MINUTE_MS - quietMs();
  if (left <= 0) {
    void signOut();
    return;
  }
  setSignOutAt(left <= IDLE_WARNING_MS ? Date.now() + left : null);
  timer = setTimeout(check, left <= IDLE_WARNING_MS ? left : left - IDLE_WARNING_MS);
};

const onInput = (): void => {
  if (limitMinutes === null || leaving || !useAuthStore.getState().isAuthenticated) return;
  // The computer slept past the limit and no timer ran: this input comes too late.
  if (quietMs() >= limitMinutes * MINUTE_MS) {
    void signOut();
    return;
  }
  const warned = signOutAt !== null;
  if (warned || Date.now() - toldTabsAt >= TELL_TABS_EVERY_MS) tellTabs();
  // Otherwise the running timer looks again by itself.
  if (warned) check();
};

/** What the server said. Called with every version answer; an older server sends nothing. */
export const setIdleSignOutMinutes = (value: unknown): void => {
  const next = asLimit(value);
  if (next === limitMinutes) return;
  const wasOff = limitMinutes === null;
  limitMinutes = next;
  write(LIMIT_KEY, next);
  // An old time from before the limit was on must not count.
  if (wasOff) tellTabs();
  if (next === null) write(INPUT_KEY, null);
  check();
};

/** Once, before the first render. */
export const startIdleSignOut = (): void => {
  if (started) return;
  started = true;
  limitMinutes = asLimit(read(LIMIT_KEY));
  if (limitMinutes !== null && useAuthStore.getState().isAuthenticated) {
    // The page was closed (or asleep) past the limit: opening it is not "still here".
    if ((msSinceToldInput() ?? 0) >= limitMinutes * MINUTE_MS) void signOut();
    else tellTabs();
  }
  const onStorage = (event: StorageEvent) => {
    if (event.key === INPUT_KEY && signOutAt !== null) check();
  };
  window.addEventListener('storage', onStorage);
  teardown = [
    () => window.removeEventListener('storage', onStorage),
    onUserInput(onInput),
    useAuthStore.subscribe((state, previous) => {
      if (state.isAuthenticated === previous.isAuthenticated) return;
      if (state.isAuthenticated && limitMinutes !== null) tellTabs();
      check();
    }),
  ];
  check();
};

/** Test seam: forget everything. */
export const stopIdleSignOut = (): void => {
  stopTimer();
  teardown.forEach((undo) => undo());
  teardown = [];
  started = false;
  leaving = false;
  limitMinutes = null;
  toldTabsAt = 0;
  setSignOutAt(null);
};
