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
import { loginPathFor, routePath } from '@/lib/postLoginRedirect';
import {
  forgetSignOutOnItsWay,
  noteSignOutOnItsWay,
  SIGN_OUT_WAIT_MS,
} from '@/lib/signOutInFlight';
import { noteIdleSignOut } from '@/lib/unsentDrafts';
import { reconnectSocketAfterServerCut } from '@/lib/socketManager';
import { msSinceHandsInput, onUserInput, type InputKind } from '@/lib/userIdle';
import { useAuthStore } from '@/stores/authStore';

const LIMIT_KEY = 'session.idleMinutes';
const INPUT_KEY = 'session.lastInputAt';
/** Since when the server has said nothing about the limit (`noteServerSilentOnIdleLimit`). */
const SILENT_KEY = 'session.idleLimitSilentSince';
/** Ends the session of the refresh token the browser holds. */
const END_URL = '/api/auth/refresh/end';
/**
 * The server could not be told of a sign-out (yet): tried again at the next load or connection.
 * Holds WHEN the sign-out was, so a session found later can be told from a sign-in made since.
 */
const PENDING_KEY = 'session.signOutPending';
const MINUTE_MS = 60_000;
/** The warning is up for the last minute. */
export const IDLE_WARNING_MS = MINUTE_MS;
/** Input is told to the other tabs this often at most. */
const TELL_TABS_EVERY_MS = 5_000;
/** The clocks are read at least this often: a sleeping computer runs no timer. */
const LOOK_EVERY_MS = 30_000;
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
  STAYS_ON.has(routePath(pathname)) || routePath(pathname).startsWith('/track/');
/**
 * A session that began this much later than the last input is a new sign-in. The margin: a
 * sign-in is told to the tabs as input a few seconds after its session begins.
 */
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
  if (at === null) return null;
  if (at > Date.now()) {
    // The clock was set back (a time sync after sleep): how long ago the input was is not known.
    // It counts from now, for every tab — read as "nothing told", a tab nobody had touched since
    // its load signed everybody out at the next look.
    write(INPUT_KEY, Date.now());
    return 0;
  }
  return Date.now() - at;
};

const quietMs = (): number =>
  Math.min(ownClock ? msSinceHandsInput() : Infinity, msSinceToldInput() ?? Infinity);

const tellTabs = (): void => {
  toldTabsAt = Date.now();
  write(INPUT_KEY, toldTabsAt);
};

/**
 * Ends the session on the server by its refresh token: the access token has usually expired by now,
 * and `/api/auth/logout` knows the session only by that one.
 */
const endSession = (): Promise<void> => {
  const abort = new AbortController();
  const call = (async () => {
    try {
      await apiClient.post(END_URL, undefined, { signal: abort.signal });
      write(PENDING_KEY, null);
    } catch {
      // Still pending, whatever the refusal: `startIdleSignOut` tries again. Also after a 404 —
      // a gateway that does not know the address yet answers it as much as a server from before
      // the feature does, and the session it leaves alive must not come back at the single
      // sign-on address. (A server from before the feature is told apart there, by its answer
      // about the session: `sessionBeganAfter`.)
    }
  })();
  // A sign-in made meanwhile waits for it (lib/signOutInFlight.ts).
  noteSignOutOnItsWay(call, abort);
  return call;
};

const retryPending = (): void => {
  // Not while a single sign-on return is being decided: the cookies may be a new sign-in's.
  if (deciding) return;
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
  write(PENDING_KEY, Date.now());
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

const onInput = (event: Event | undefined, kind: InputKind): void => {
  // The window's focus and the tab coming to the front are not somebody at the keyboard: a
  // notification or a waking screen does both. They neither keep the session nor end it.
  if (kind !== 'hands') return;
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

/**
 * What the server said. Called with every version answer. Only an answer counts: a number in the
 * range, or an explicit `null` (no limit). An answer WITHOUT the field — a proxy's page, an older
 * instance during a deploy — says nothing: taken for "no limit", one such answer switched the
 * limit off in every tab and the next good one started the whole time again.
 */
export const setIdleSignOutMinutes = (value: unknown): void => {
  const next = asLimit(value);
  if (value !== null && next === null) return;
  if (read(SILENT_KEY) !== null) write(SILENT_KEY, null);
  if (next === limitMinutes) return;
  const wasOff = limitMinutes === null;
  limitMinutes = next;
  reconnectSocketAfterServerCut(next !== null);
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
 * A well-formed version answer with no word about the limit: a server from before the feature (a
 * rollback, or the older instance while a deploy rolls). One says nothing — the next answer may
 * come from the newer instance. Only when the server stays silent for this long is the limit
 * taken as gone; a browser would otherwise keep it for ever.
 *
 * Counted by all tabs together and across reloads (localStorage): a tab hardly ever asks twice,
 * and every idle sign-out reloads the page — counted per load, a rolled-back server's limit never
 * went. And any answer that names the limit, in any tab, starts the count again: two answers from
 * the older instance in one tab must not take the limit from tabs that have just heard it.
 */
const SILENT_FOR_MS = 10 * MINUTE_MS;
export const noteServerSilentOnIdleLimit = (): void => {
  if (limitMinutes === null) return;
  const since = read(SILENT_KEY);
  // No count yet, or one from a clock since set back: it starts now.
  if (since === null || since > Date.now()) {
    write(SILENT_KEY, Date.now());
    return;
  }
  if (Date.now() - since >= SILENT_FOR_MS) setIdleSignOutMinutes(null);
};

/**
 * Back from single sign-on with cookies that may be an old session's (the last input is past the
 * limit, or a sign-out the server never heard of): a new sign-in, or the old session and somebody
 * who typed the address? Only the server knows when the session began. No answer, or a session
 * that did not begin at least `marginMs` after `at` (this browser's clock): signed out. So is a
 * session that began longer ago than `olderThanMs` (the limit): nothing was typed since it began
 * (the last input is older still), so it has itself been unused for longer than the limit.
 *
 * A server that names the session and does not say when it began is one from before the feature
 * (a rollback): it has no limit to keep, and refusing its sessions locked single sign-on out of
 * this browser. Its session may go on.
 */
const sessionBeganAfter = async (
  at: number,
  marginMs: number,
  olderThanMs: number | null
): Promise<boolean> => {
  try {
    const answer = await apiClient.get<{
      data?: { isCurrent?: unknown; signedInAgoMs?: unknown }[];
    }>('/api/auth/sessions');
    const list = Array.isArray(answer.data?.data) ? answer.data.data : [];
    const current = list.find((session) => session.isCurrent === true);
    if (current === undefined) return false;
    if (!('signedInAgoMs' in current)) return true;
    const ago = current.signedInAgoMs;
    if (typeof ago !== 'number' || !Number.isFinite(ago)) return false;
    if (olderThanMs !== null && ago >= olderThanMs) return false;
    // `ago` is a length of time by the server's clock, so the two clocks need not agree.
    return ago + marginMs < Date.now() - at;
  } catch {
    return false;
  }
};

/**
 * Ask, and until the answer the clocks decide nothing and the page shows nothing
 * (`whenIdleSignOutDecided`). `stillAsked`: asked again after the answer — the server may have
 * taken the limit away meanwhile.
 */
const decideAtSsoReturn = (at: number, marginMs: number, stillAsked: () => boolean): void => {
  deciding = true;
  const olderThanMs = limitMinutes === null ? null : limitMinutes * MINUTE_MS;
  decided = sessionBeganAfter(at, marginMs, olderThanMs).then((isNew) => {
    deciding = false;
    if (!isNew && stillAsked()) {
      void signOut();
      // The page is leaving: it shows nothing of the old session.
      return new Promise<void>(() => undefined);
    }
    write(PENDING_KEY, null);
    ownClock = true;
    if (limitMinutes !== null) tellTabs();
    check();
    return undefined;
  });
};

/** The page may show what the session holds: resolves at once except on the way back from SSO. */
export const whenIdleSignOutDecided = (): Promise<void> => decided;

/** Once, before the first render. */
export const startIdleSignOut = (): void => {
  if (started) return;
  started = true;
  limitMinutes = asLimit(read(LIMIT_KEY));
  reconnectSocketAfterServerCut(limitMinutes !== null);
  const onSsoReturn = routePath(window.location.pathname) === '/sso/callback';
  if (limitMinutes !== null && useAuthStore.getState().isAuthenticated) {
    // The page was closed (or asleep) past the limit: opening it is not "still here", and neither
    // is a reload — the time goes on from the last input any tab told.
    const quiet = msSinceToldInput();
    if (quiet === null) {
      // Nothing told (a first load, storage blocked): this tab counts from now.
      ownClock = true;
      tellTabs();
    } else if (quiet >= limitMinutes * MINUTE_MS) {
      // The cookies may be those of a sign-in made a moment ago at the identity provider.
      if (onSsoReturn) {
        decideAtSsoReturn(Date.now() - quiet, NEW_SIGN_IN_MARGIN_MS, () => limitMinutes !== null);
      } else void signOut();
    }
  } else if (onSsoReturn) {
    // Signed out here, and the server never heard of it (offline): its cookies are still in the
    // browser, and this page signs in from cookies. Only a session that began AFTER that sign-out
    // may go on; the old one is ended now. (No retry of the pending call here: it could reach the
    // server after a new sign-in's cookies are in place and end that one.)
    const signedOutAt = read(PENDING_KEY);
    if (signedOutAt !== null) decideAtSsoReturn(signedOutAt, 0, () => true);
  } else retryPending();
  const onStorage = (event: StorageEvent) => {
    if (event.key === INPUT_KEY && signOutAt !== null) check();
    // Another tab learned that the server has a limit now (or none any more): this tab's work counts
    // from then on. An open tab hardly ever asks the server for it again.
    if (event.key === LIMIT_KEY) {
      setIdleSignOutMinutes(event.newValue === null ? null : Number(event.newValue));
    }
  };
  // A page kept by the browser after the sign-out left it (Back): it starts again from nothing.
  // And a page the browser kept from before the limit ran out (Back, Forward): its timers did not
  // run meanwhile, so the clocks are read now, not at the next look.
  const onPageShow = (event: PageTransitionEvent) => {
    if (!event.persisted) return;
    if (leaving) window.location.reload();
    else check();
  };
  window.addEventListener('storage', onStorage);
  window.addEventListener('online', retryPending);
  window.addEventListener('pageshow', onPageShow);
  teardown = [
    () => window.removeEventListener('storage', onStorage),
    () => window.removeEventListener('online', retryPending),
    () => window.removeEventListener('pageshow', onPageShow),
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
  forgetSignOutOnItsWay();
  decided = Promise.resolve();
  deciding = false;
  limitMinutes = null;
  reconnectSocketAfterServerCut(false);
  toldTabsAt = 0;
  setSignOutAt(null);
};
