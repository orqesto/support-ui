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
import { noteIdleSignOut } from '@/lib/unsentDrafts';
import { msSinceInput, onUserInput } from '@/lib/userIdle';
import { useAuthStore } from '@/stores/authStore';

const LIMIT_KEY = 'session.idleMinutes';
const INPUT_KEY = 'session.lastInputAt';
/** The server could not be told of a sign-out: tried again at the next load or connection. */
const PENDING_KEY = 'session.signOutPending';
const MINUTE_MS = 60_000;
/** The warning is up for the last minute. */
export const IDLE_WARNING_MS = MINUTE_MS;
/** Input is told to the other tabs this often at most. */
const TELL_TABS_EVERY_MS = 5_000;
/** The clocks are read at least this often: a sleeping computer runs no timer. */
const LOOK_EVERY_MS = 30_000;
/** How long the sign-out may wait for the server before the page leaves anyway. */
const SIGN_OUT_WAIT_MS = 3_000;
const END_URL = '/api/auth/refresh/end';
/**
 * Pages a signed-out visitor may be on: the sign-out there ends the session and stays. Sent to
 * /login, a password-reset or verification link lost its token, and a tracking page asked a
 * customer's agent to sign in.
 */
const STAYS_ON = new Set([
  '/login',
  '/signup',
  '/forgot-password',
  '/reset-password',
  '/verify-email',
]);
const staysOnPage = (pathname: string): boolean =>
  STAYS_ON.has(pathname) || pathname.startsWith('/track/');
/** A session that began this much later than the last input is a new sign-in (clocks differ). */
const NEW_SIGN_IN_MARGIN_MS = MINUTE_MS;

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
/**
 * This tab's own clock counts. It starts at the LOAD, and a load is not somebody at the keyboard (a
 * page that reloads itself would never sign out): until the first real input here, only the time
 * the tabs keep together counts.
 */
let ownClock = false;
/** The call that ends the session on the server, while it runs. */
let ending: Promise<void> | null = null;
/** Resolves when a load has decided whether the session it found may go on (single sign-on). */
let decided: Promise<void> = Promise.resolve();
/** While that is asked, the clocks decide nothing. */
let deciding = false;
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
/** This server asks for the automatic sign-out. Told through `onSignOutAtChange` as well. */
export const hasIdleLimitSnapshot = (): boolean => limitMinutes !== null;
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

const quietMs = (): number =>
  Math.min(ownClock ? msSinceInput() : Infinity, msSinceToldInput() ?? Infinity);

const tellTabs = (): void => {
  toldTabsAt = Date.now();
  write(INPUT_KEY, toldTabsAt);
};

/**
 * Ends the session on the server by its refresh token: the access token has usually expired by now,
 * and `/api/auth/logout` knows the session only by that one.
 */
const endSession = (): Promise<void> => {
  const call = (async () => {
    try {
      await apiClient.post(END_URL);
      write(PENDING_KEY, null);
    } catch {
      // Still pending: `startIdleSignOut` tries again.
    }
  })();
  ending = call;
  void call.then(() => {
    if (ending === call) ending = null;
  });
  return call;
};

/**
 * A sign-in waits for a sign-out that is still on its way: answered after the sign-in, it would
 * delete the new cookies. Not for ever: the server may never answer.
 */
const signInAfterSignOut = async <Config extends { url?: string }>(
  config: Config
): Promise<Config> => {
  const url = config.url ?? '';
  if (ending !== null && url.includes('/api/auth/') && !url.includes(END_URL)) {
    await Promise.race([ending, new Promise((resolve) => setTimeout(resolve, SIGN_OUT_WAIT_MS))]);
  }
  return config;
};

const retryPending = (): void => {
  if (read(PENDING_KEY) !== null && !useAuthStore.getState().isAuthenticated) void endSession();
};

const signOut = async (): Promise<void> => {
  if (leaving) return;
  leaving = true;
  stopTimer();
  setSignOutAt(null);
  const login = loginPathFor(window.location);
  const stays = staysOnPage(window.location.pathname);
  noteIdleSignOut();
  write(PENDING_KEY, 1);
  // The screen first: it must not wait for the network. What was typed stays for the same person.
  useAuthStore.getState().logout({ keepDrafts: true });
  if (stays) {
    // The page needs no session and keeps its address (a reset link, a tracking page).
    void endSession();
    leaving = false;
    return;
  }
  sessionStorage.clear();
  await Promise.race([
    endSession(),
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
  if (leaving || deciding) return;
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
  timer = setTimeout(
    check,
    Math.min(left <= IDLE_WARNING_MS ? left : left - IDLE_WARNING_MS, LOOK_EVERY_MS)
  );
};

const onInput = (event?: Event): void => {
  if (limitMinutes === null || leaving || deciding) return;
  if (!useAuthStore.getState().isAuthenticated) return;
  // The computer slept past the limit and no timer ran: this input comes too late.
  if (quietMs() >= limitMinutes * MINUTE_MS) {
    void signOut();
    return;
  }
  const warned = signOutAt !== null;
  // The key that answers the warning is only that: Escape must not also close the form below it.
  if (warned && event?.type === 'keydown') event.stopImmediatePropagation();
  // `abs`: a clock set back must not keep this tab silent.
  if (warned || Math.abs(Date.now() - toldTabsAt) >= TELL_TABS_EVERY_MS) tellTabs();
  // After the check above: the time this input ends was the tabs' time, not the time since the load.
  ownClock = true;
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
  if (wasOff) {
    ownClock = true;
    tellTabs();
  }
  if (next === null) write(INPUT_KEY, null);
  watchers.forEach((watcher) => watcher());
  check();
};

/**
 * Back from single sign-on with the last input past the limit: a new sign-in, or the old session
 * and somebody who typed the address? Only the server knows when the session began. No answer, or
 * a session older than the last input: signed out.
 */
const sessionBeganAfter = async (quiet: number): Promise<boolean> => {
  try {
    const answer = await apiClient.get<{
      data?: { isCurrent?: unknown; signedInAgoMs?: unknown }[];
    }>('/api/auth/sessions');
    const list = Array.isArray(answer.data?.data) ? answer.data.data : [];
    const ago = list.find((session) => session.isCurrent === true)?.signedInAgoMs;
    return typeof ago === 'number' && Number.isFinite(ago) && ago + NEW_SIGN_IN_MARGIN_MS < quiet;
  } catch {
    return false;
  }
};

/** The page may show what the session holds: resolves at once except on the way back from SSO. */
export const whenIdleSignOutDecided = (): Promise<void> => decided;

/** Once, before the first render. */
export const startIdleSignOut = (): void => {
  if (started) return;
  started = true;
  limitMinutes = asLimit(read(LIMIT_KEY));
  if (limitMinutes !== null && useAuthStore.getState().isAuthenticated) {
    // The page was closed (or asleep) past the limit: opening it is not "still here", and neither
    // is a reload — the time goes on from the last input any tab told.
    const quiet = msSinceToldInput();
    if (quiet === null) {
      // Nothing told (a first load, storage blocked): this tab counts from now.
      ownClock = true;
      tellTabs();
    } else if (quiet >= limitMinutes * MINUTE_MS) {
      if (window.location.pathname === '/sso/callback') {
        // The cookies may be those of a sign-in made a moment ago at the identity provider.
        deciding = true;
        decided = sessionBeganAfter(quiet).then((isNew) => {
          deciding = false;
          if (!isNew) {
            void signOut();
            // The page is leaving: it shows nothing of the old session.
            return new Promise<void>(() => undefined);
          }
          ownClock = true;
          tellTabs();
          check();
          return undefined;
        });
      } else void signOut();
    }
  } else if (window.location.pathname !== '/sso/callback') retryPending();
  const onStorage = (event: StorageEvent) => {
    if (event.key === INPUT_KEY && signOutAt !== null) check();
    // Another tab learned that the server has a limit now (or none any more): this tab's work counts
    // from then on. An open tab hardly ever asks the server for it again.
    if (event.key === LIMIT_KEY) {
      setIdleSignOutMinutes(event.newValue === null ? null : Number(event.newValue));
    }
  };
  // A page kept by the browser after the sign-out left it (Back): it starts again from nothing.
  const onPageShow = (event: PageTransitionEvent) => {
    if (event.persisted && leaving) window.location.reload();
  };
  window.addEventListener('storage', onStorage);
  window.addEventListener('online', retryPending);
  window.addEventListener('pageshow', onPageShow);
  const interceptor = apiClient.interceptors.request.use(signInAfterSignOut);
  teardown = [
    () => window.removeEventListener('storage', onStorage),
    () => window.removeEventListener('online', retryPending),
    () => window.removeEventListener('pageshow', onPageShow),
    () => apiClient.interceptors.request.eject(interceptor),
    onUserInput(onInput),
    useAuthStore.subscribe((state, previous) => {
      if (state.isAuthenticated === previous.isAuthenticated) return;
      if (state.isAuthenticated) {
        // A sign-in on a page that outlived its sign-out ("Stay" on the leave question): the limit
        // holds for the new session too.
        leaving = false;
        ownClock = true;
        write(PENDING_KEY, null);
        if (limitMinutes !== null) tellTabs();
      }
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
  ownClock = false;
  ending = null;
  decided = Promise.resolve();
  deciding = false;
  limitMinutes = null;
  toldTabsAt = 0;
  setSignOutAt(null);
};
