import { noteIfUnreachable } from '@/lib/backendReachability';
import axios, {
  type AxiosAdapter,
  type AxiosResponse,
  type InternalAxiosRequestConfig,
} from 'axios';
import { EVERY_TEAM_HEADER } from './everyTeamHeader';
import { loginPathFor } from '@/lib/postLoginRedirect';
import { API_BASE_URL } from './config';
import { checkFirstWrite } from './wakeCheck';
import {
  clearUnsentDraftsOfWorkspace,
  forgetDraftsOfRevokedLogin,
  signedInSince,
} from './unsentDrafts';
import { holdWhileIdle, identifyHeldReads, shareAfterWake } from './idleGate';
import { signInAfterSignOut } from './signOutInFlight';
import { isPlanLimitBody, withFailedFields } from '@/lib/errorMessages';
import { rateLimitRetryAfterMs } from '@/lib/rateLimit';
import { HIPAA_OFF_TEXT, isHipaaBlocked } from '@/lib/hipaa';
import { toast } from '@/lib/toast';
import { logger } from '@/lib/logger';
import { clearScopedLookupsAfterWrite } from '@/lib/scopedLookup';
import {
  adoptSessionRenewedSince,
  isAccessTokenExpired,
  noteSessionIssued,
  noteSessionRenewed,
  onSessionRenewed,
} from '@/lib/sessionClock';
import { useAuthStore } from '@/stores/authStore';
import { useScopeStore } from '@/stores/scopeStore';
import { useDepartmentContextStore } from '@/stores/departmentContextStore';
import { useSubscriptionGateStore } from '@/stores/subscriptionGateStore';
import { AI_REFUSAL_CODES } from '@/lib/starterAllowance';
import { isDatabasePauseCode, useDatabaseStatusStore } from '@/stores/databaseStatusStore';

/** 402 codes that are a step-level or AI refusal, never the app-wide subscription gate. */
const NOT_A_SUBSCRIPTION_GATE: ReadonlySet<string> = new Set([
  'MANAGED_DB_NOT_ENTITLED',
  ...AI_REFUSAL_CODES,
]);

/**
 * 5xx codes whose `error` is written for the person and says what to do: shown as sent, not
 * masked as "A server error occurred". PERSONAL_DATA_CHECK_NOT_RECORDED: a KB write refused (503)
 * because its "not yet checked for personal data" record could not be written — "Not saved: …
 * Try again." Nothing internal is in it.
 */
const SHOWN_5XX_CODES: ReadonlySet<string> = new Set(['PERSONAL_DATA_CHECK_NOT_RECORDED']);

declare module 'axios' {
  interface AxiosRequestConfig {
    /**
     * The workspace THIS request is for, named by the caller — sent as `X-Organization-Context`
     * in every scope, the platform console included (Console → Maintenance runs a repair in the
     * workspace picked on the page). Explicit per call, never a default: a request without it
     * keeps the scope rules below.
     */
    organizationContext?: number;
    /**
     * A POST that only READS — a list or count whose filters travel in the body (searchPost.ts,
     * the threads list, the board, ticket counts). A 429 retries it as it does a GET: replaying it
     * changes nothing. Never set on a write.
     */
    readOnly?: boolean;
  }
}

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
  withCredentials: true, // Enable sending cookies with requests
});

/*
  The thread header's side reads (labels, tickets, merges, participants, KB references) that one
  render asks for together go out as ONE request (threadContextBatch, loaded on its first use);
  everything else goes straight to the browser's transport. The test here is only a cheap
  pre-filter — the batching module decides.
*/
const MAY_FOLD =
  /\/api\/(labels\/messages\/\d+|messages\/\d+\/(tickets|merges|participants|kb-references))$/;
const browserTransport = axios.getAdapter(axios.defaults.adapter);
let foldingTransport: Promise<AxiosAdapter> | null = null;
apiClient.defaults.adapter = shareAfterWake((config) => {
  if (!MAY_FOLD.test(config.url ?? '')) return browserTransport(config);
  foldingTransport ??= import('./threadContextBatch').then((mod) =>
    mod.withThreadContextBatching(browserTransport)
  );
  return foldingTransport.then((transport) => transport(config));
});

/**
 * Request-context interceptor (exported for unit testing — see api-client.scope.test.ts).
 *
 * D-ADM-1 scope contract: requests to the Alliance console API (`/api/alliances`) carry
 * `X-Alliance-Context` (from the URL-derived scopeStore) and MUST NOT carry
 * `X-Organization-Context` — the two scopes are mutually exclusive. Both headers are
 * transport-only; the backend authorizes from the route param, never from these headers.
 * All other requests keep the existing org-context behavior verbatim.
 */
export const applyRequestContext = (
  config: InternalAxiosRequestConfig
): InternalAxiosRequestConfig => {
  // For FormData (file uploads), remove the default Content-Type so the browser
  // can set multipart/form-data with the correct boundary automatically.
  if (config.data instanceof FormData) {
    delete config.headers['Content-Type'];
  }

  const { scope, allianceId } = useScopeStore.getState();
  if (config.url?.startsWith('/api/alliances')) {
    // Alliance-scoped: never leak the org context onto a cross-org console call.
    delete config.headers['X-Organization-Context'];
    if (allianceId !== null) {
      config.headers['X-Alliance-Context'] = String(allianceId);
    }
  } else if (config.organizationContext) {
    config.headers['X-Organization-Context'] = String(config.organizationContext);
  } else if (scope === 'platform') {
    // Platform (global-admin) console: cross-org by definition (D-ADM-1) — never attach
    // an org context onto a platform call. The BE authorizes the global admin from the
    // role, not a header; a stale org context could scope a reused handler to one org.
    delete config.headers['X-Organization-Context'];
  } else {
    // Add selected organization context — read directly from Zustand store to avoid
    // JSON.parse(localStorage) on every request (avoids parsing cost and stale-parse issues).
    //
    // ⚠ Do NOT fall back to `user.organizationId` here. It was tried and reverted: a
    // transport-level fallback cannot tell a read from a destructive write, and it
    // defeats deliberate fail-closed guards. deleteUser (userController.ts:1288) returns
    // 400 asking a global admin to pick a workspace before removing a user who belongs to
    // MULTIPLE workspaces — supplying a default silently removes them from the admin's own
    // workspace instead. Where a default is safe, do it per-endpoint on the server, the way
    // skillLabelController.ts:46 already does.
    const selectedOrgId = useAuthStore.getState().selectedOrganizationId;
    if (selectedOrgId) {
      config.headers['X-Organization-Context'] = String(selectedOrgId);
      logger.debug(
        `🏢 [API] Organization Context set | ${config.method?.toUpperCase()} ${config.url}`
      );
    } else {
      logger.warn(
        '⚠️ [API] No organization context set!',
        config.method?.toUpperCase(),
        config.url
      );
    }
  }

  // Add department context filter — attach CSV header when user has narrowed their view.
  // A request that must describe the WHOLE workspace whatever team the header has selected
  // (what automatic replies will send from) opts out with EVERY_TEAM_HEADER, which never leaves.
  const selectedDeptIds = useDepartmentContextStore.getState().getSelectedDeptIds();
  const headers = config.headers as Record<string, unknown>;
  if (headers[EVERY_TEAM_HEADER]) {
    delete headers[EVERY_TEAM_HEADER];
  } else if (selectedDeptIds.length > 0) {
    config.headers['X-Department-Context'] = selectedDeptIds.join(',');
  }

  return config;
};

// Request interceptor to add auth token and organization/alliance context
apiClient.interceptors.request.use(applyRequestContext, (error: unknown) =>
  Promise.reject(error instanceof Error ? error : new Error(String(error)))
);

/** A request we have already retried once after refreshing. Marked so it can never loop. */
type RetriableConfig = InternalAxiosRequestConfig & {
  _sessionRetry?: boolean;
  _rateLimitRetry?: boolean;
};

/**
 * Endpoints whose own 401 must NOT be answered by refreshing.
 *
 * These are the calls that ESTABLISH or END a session rather than use one. A 401 from
 * `/api/auth/login` means the password was wrong — refreshing would be an irrelevant round trip
 * whose failure then signs the user out of a session they never had. `/api/auth/refresh` is
 * excluded for the obvious reason.
 *
 * ⚠️ Deliberately NOT "everything under /api/auth". `2fa/setup`, `2fa/disable`,
 * `switch-organization` and `my-organizations` are called from inside a live session and MUST be
 * refreshable like any other request — only the login-time siblings belong here.
 */
const SESSION_ESTABLISHING_PATHS = [
  '/api/auth/refresh',
  '/api/auth/login',
  '/api/auth/logout',
  '/api/auth/signup',
  '/api/auth/register',
  '/api/auth/2fa/authenticate',
  '/api/auth/select-organization',
  '/api/auth/forgot-password',
  '/api/auth/reset-password',
  '/api/auth/verify-email',
  '/api/auth/resend-verification',
  '/api/auth/check-email',
  '/api/auth/validate-invitation',
  '/api/auth/sso/',
];

const isRefreshable = (url: string | undefined): boolean =>
  !SESSION_ESTABLISHING_PATHS.some((path) => (url ?? '').startsWith(path));

/**
 * The refresh currently in flight, shared by everyone who hits a 401 while it runs.
 *
 * Single-flight is not an optimisation here, it is the correctness property. The app fires many
 * requests at once, so an expired access token produces a burst of simultaneous 401s. Letting
 * each one refresh independently means several rotations of the same refresh token in the same
 * instant — which the backend correctly reads as token REUSE and answers by revoking the whole
 * family. Racing to renew the session would be the thing that destroys it.
 */
let refreshInFlight: Promise<void> | null = null;

/**
 * A renewal the server REFUSED FOR RATE (429), and until when it asked us to stop.
 *
 * A 429 says nothing about the session: the refresh token is still good, the server just will not
 * rotate it yet. Signing the user out for it put them on a login page that the same limit then
 * refused too ("Too many login attempts"). Until the wait is over, renewal answers with the same
 * refusal at once — every request that 401s in the meantime would otherwise ask again and keep
 * the bucket full. The wait is capped at a minute: the server may name its whole window (up to
 * fifteen), and every request that 401s fails until renewal is tried again — one more refused
 * attempt a minute per tab costs the server little and gives the user their app back sooner.
 */
let refreshRefused: { until: number; error: Error } | null = null;
const REFRESH_REFUSED_DEFAULT_WAIT_MS = 60_000;
const REFRESH_REFUSED_MAX_WAIT_MS = 60_000;
const REFRESH_FAILED_MAX_WAIT_MS = 30_000;
let failuresInARow = 0;

export const isRateLimited = (err: unknown): boolean =>
  (err as { response?: { status?: number } } | undefined)?.response?.status === 429;

/**
 * Does a failed renewal mean the session is over? Only when the server SAID so (a 4xx other than
 * "slow down"). No answer and a 5xx say nothing about the session: signing out for them would end
 * a good session because the network or the database was a moment late.
 */
export const endsSession = (err: unknown): boolean => {
  const status = (err as { response?: { status?: number } } | undefined)?.response?.status;
  return status !== undefined && status >= 400 && status < 500 && status !== 408 && status !== 429;
};

const refusedWaitMs = (err: unknown): number => {
  const seconds = Number(
    (err as { response?: { data?: { retryAfter?: unknown } } } | undefined)?.response?.data
      ?.retryAfter
  );
  return Number.isFinite(seconds) && seconds > 0
    ? Math.min(seconds * 1000, REFRESH_REFUSED_MAX_WAIT_MS)
    : REFRESH_REFUSED_DEFAULT_WAIT_MS;
};

/** How long until renewal will be tried again after a refusal for rate; 0 when it is not held. */
export const refreshRetryInMs = (): number =>
  refreshRefused ? Math.max(0, refreshRefused.until - Date.now()) : 0;

/** Test seam: forget a refusal, so one test's cool-down cannot leak into the next. */
export const resetRefreshRefusal = (): void => {
  refreshRefused = null;
  failuresInARow = 0;
};

const errorCodeOf = (data: unknown): unknown =>
  (data as { code?: unknown } | null | undefined)?.code;

/** The session was revoked or the person lost access: the server's word, from any 401 or renewal. */
const REVOKED = 'AUTH_SESSION_REVOKED';
const isRevoked = (err: unknown): boolean =>
  errorCodeOf((err as { response?: { data?: unknown } } | undefined)?.response?.data) === REVOKED;

const RENEWAL_LOCK = 'session-renewal';
/** A renewal in another tab that hangs must not hold this tab's for ever. */
const RENEWAL_LOCK_WAIT_MS = 10_000;

/**
 * One renewal at a time across this browser's TABS (they share the cookies). A tab that waited
 * while another renewed takes that renewal instead of making a second one. Without the Web Locks
 * API the server's 409 still covers two tabs renewing in the same moment.
 */
const renewOncePerBrowser = async (): Promise<void> => {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  if (!locks) return requestRefresh();
  const askedAt = Date.now();
  let mine = false;
  const giveUp = new AbortController();
  const timer = setTimeout(() => giveUp.abort(), RENEWAL_LOCK_WAIT_MS);
  try {
    await locks.request(RENEWAL_LOCK, { signal: giveUp.signal }, async () => {
      mine = true;
      clearTimeout(timer);
      if (!adoptSessionRenewedSince(askedAt)) await requestRefresh();
    });
  } catch (err) {
    if (mine) throw err;
    // Never got the lock: renew anyway, as before locks.
    if (!adoptSessionRenewedSince(askedAt)) await requestRefresh();
  } finally {
    clearTimeout(timer);
  }
};

/** A renewal that hangs must end: other tabs wait for it (RENEWAL_LOCK). */
const RENEWAL_TIMEOUT_MS = 30_000;

/**
 * Between the tries after a 409 that left no login here. The server answers 409 for a minute after
 * a renewal, then gives a lost one out once more; the waits together are longer than that.
 */
const LOST_RENEWAL_WAITS_MS = [2_000, 10_000, 20_000, 31_000, 5_000];

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Asks the server, with whatever cookies there are. A 401 is the only "no". */
const isLoggedIn = async (): Promise<boolean> => {
  try {
    await axios.get(`${API_BASE_URL}/api/users/me`, {
      withCredentials: true,
      timeout: RENEWAL_TIMEOUT_MS,
    });
    return true;
  } catch (err) {
    const status = (err as { response?: { status?: number } } | undefined)?.response?.status;
    // Revoked is an answer, not a missing cookie: no point waiting for the minute to pass.
    if (isRevoked(err)) throw err;
    if (status === 401) return false;
    // It answered something else (402, 403): the login is fine. No answer or a 5xx: not known.
    if (status !== undefined && status < 500) return true;
    throw err;
  }
};

const postRefresh = async (): Promise<void> => {
  // A bare axios call, not `apiClient` — going through the instance would re-enter this same
  // interceptor on failure and recurse.
  const response = await axios.post<{ data?: { expiresIn?: string } }>(
    `${API_BASE_URL}/api/auth/refresh`,
    {},
    { withCredentials: true, timeout: RENEWAL_TIMEOUT_MS }
  );
  // The server states the lifetime of the token it just minted: the renewal scheduler runs ahead of
  // it, and it is the only source that is right on every deployment.
  noteSessionRenewed(response.data?.data?.expiresIn);
};

/**
 * 409: renewed moments ago. If the answer of that renewal was LOST (the page was reloaded, the tab
 * closed, the laptop slept), this browser has no login although the session is alive. So the 409 is
 * believed only once a request works; until then renewal is tried again, past the server's window.
 * Only when that fails too is the session over.
 */
const settleAlreadyRenewed = async (): Promise<void> => {
  for (const waitMs of [...LOST_RENEWAL_WAITS_MS, null]) {
    if (await isLoggedIn()) {
      // Fresh cookies we did not mint: the schedule must move too. No lifetime to learn.
      noteSessionRenewed();
      return;
    }
    if (waitMs === null) break;
    if (waitMs === LOST_RENEWAL_WAITS_MS[1]) sayRestoring();
    await wait(waitMs);
    try {
      await postRefresh();
      return;
    } catch (err) {
      if ((err as { response?: { status?: number } } | undefined)?.response?.status !== 409)
        throw err;
    }
  }
  throw Object.assign(new Error('Session could not be renewed'), { response: { status: 401 } });
};

const sayRestoring = (): void => {
  void import('@/lib/toast').then(({ toast }) =>
    toast.info('Restoring your sign-in. This can take up to a minute.')
  );
};

const requestRefresh = async (): Promise<void> => {
  try {
    await postRefresh();
  } catch (err) {
    const status = (err as { response?: { status?: number } } | undefined)?.response?.status;
    // 409 is NOT a failure: the token was renewed moments ago. Usually by another TAB, whose
    // answer set the new cookies for this one too — but not always, see settleAlreadyRenewed.
    if (status === 409) {
      await settleAlreadyRenewed();
      return;
    }
    throw err instanceof Error ? err : new Error(String(err));
  }
};

/**
 * Renew the session if it is not already being renewed, and resolve when it has been.
 *
 * Exported because the WebSocket path needs the same guarantee: a handshake rejected for an
 * expired token must join this queue rather than start a second, competing refresh.
 */
export const ensureFreshSession = (): Promise<void> => {
  if (refreshRefused && Date.now() < refreshRefused.until) {
    return Promise.reject(refreshRefused.error);
  }
  const askedAt = Date.now();
  refreshInFlight ??= renewOncePerBrowser()
    .then(() => {
      refreshRefused = null;
      failuresInARow = 0;
    })
    .catch((err: unknown) => {
      // Here, so every renewal learns it: a request's 401, the socket, the clock, a waiting tab. The
      // person is signed out here too: on the clock's path nothing else would, and they would type
      // on into a screen that saves nothing.
      if (isRevoked(err) && forgetDraftsOfRevokedLogin(askedAt)) signOutHere();
      const error = err instanceof Error ? err : new Error(String(err));
      if (isRateLimited(err)) refreshRefused = { until: Date.now() + refusedWaitMs(err), error };
      // No answer or a 5xx: a growing pause, so a server that is down is not asked per request.
      else if (!endsSession(err)) {
        // The first failure may be one lost packet: the request's own 401 tries again at once.
        failuresInARow += 1;
        const pause = Math.min(1_000 * 2 ** (failuresInARow - 1), REFRESH_FAILED_MAX_WAIT_MS);
        if (failuresInARow > 1) refreshRefused = { until: Date.now() + pause, error };
      }
      throw error;
    })
    .finally(() => {
      refreshInFlight = null;
    });
  return refreshInFlight;
};

/**
 * Request interceptor: renew FIRST when the clock says the access token has already expired.
 *
 * The scheduled renewal (sessionRenewal.ts) normally runs a minute ahead of expiry, but a
 * backgrounded or sleeping tab does not run its timers on time. On wake, every background poller
 * fires at once, the cookie is already gone, and each one comes back 401 `AUTH_REQUIRED` before
 * the 401 path renews and replays them — a red burst in DevTools on every return to the tab.
 * Holding the request until the (single-flight) renewal settles sends it once, with a cookie.
 *
 * A failed renewal is NOT decided here: the request goes out as before and its 401 path gets its
 * own refresh attempt. Deliberately not marked as already-retried — a tab waking from sleep often
 * fails this renewal only because the network is not back yet, and marking it would turn the
 * request's later 401 into a sign-out with a valid refresh token still in the cookie jar.
 *
 * One refusal per token cycle, then the gate stands aside until a renewal succeeds. Without that,
 * the clock stays "expired" after a refusal and EVERY later request would try again — on the
 * public tracking page, which polls through this client and can carry a stale signed-in state,
 * that is a failed refresh on every poll for as long as the page is open.
 */
let renewalRefusedThisCycle = false;
// Any successful renewal, by whichever path, re-arms the gate.
onSessionRenewed(() => {
  renewalRefusedThisCycle = false;
});

export const renewIfExpired = async (
  config: InternalAxiosRequestConfig
): Promise<InternalAxiosRequestConfig> => {
  if (!useAuthStore.getState().isAuthenticated) return config;
  if (!isRefreshable(config.url)) return config;
  if (renewalRefusedThisCycle || !isAccessTokenExpired()) return config;
  try {
    await ensureFreshSession();
  } catch {
    // See the header: the request's own 401 decides whether the session is over.
    renewalRefusedThisCycle = true;
  }
  return config;
};

apiClient.interceptors.request.use(renewIfExpired);
identifyHeldReads(() => useAuthStore.getState().user?.id ?? null);
apiClient.interceptors.request.use(checkFirstWrite);
// A sign-in waits for an automatic sign-out still on its way (before the renewal above runs).
apiClient.interceptors.request.use(signInAfterSignOut);
// Added last, so it runs first: a read held while the tab is idle gets its headers and a fresh
// session when it goes out, not when it was asked for.
apiClient.interceptors.request.use(holdWhileIdle);

const AUTH_PAGES = new Set(['/login', '/signup', '/forgot-password', '/reset-password']);

/** The session is over: to the sign-in page, keeping what was typed (unless already removed). */
const signOutHere = (): void => {
  if (AUTH_PAGES.has(window.location.pathname)) return;
  useAuthStore.getState().logout({ keepDrafts: true });
  sessionStorage.clear();
  window.location.href = loginPathFor(window.location);
};

/** The server says the person is no longer a member of a workspace: their drafts there go. */
const forgetDraftsOfLostWorkspace = (data: unknown, config: RetriableConfig | undefined): void => {
  if (errorCodeOf(data) !== 'ORG_MEMBERSHIP_REQUIRED') return;
  const { user, selectedOrganizationId } = useAuthStore.getState();
  const named = Number(config?.headers?.['X-Organization-Context']);
  const workspaceId = Number.isFinite(named) && named > 0 ? named : selectedOrganizationId;
  if (user && workspaceId) clearUnsentDraftsOfWorkspace(user.id, workspaceId);
};

type MaybeRead = { method?: string; readOnly?: boolean };
/** axios itself writes `config.method` in small letters. */
const isRead = ({ method = 'get', readOnly }: MaybeRead = {}): boolean | undefined =>
  method === 'get' || readOnly;
let nextReadNotice = 0;

/**
 * Response error handler. Exported so tests can drive the REAL transformation
 * instead of hand-mirroring it: everything downstream depends on the fact that a
 * failure with a body arrives as a fresh `Error` carrying `status`/`data` and no
 * `.response`, and a hand-written fixture cannot fail when that changes.
 */
export const handleResponseError = async (error: unknown): Promise<unknown> => {
  noteIfUnreachable(error);
  // Type guard for axios error
  const isAxiosError = (
    err: unknown
  ): err is { response?: { status?: number; data?: unknown }; config?: RetriableConfig } =>
    typeof err === 'object' && err !== null && 'response' in err;

  // 429 = the API limiter (1,000 requests a minute per address). A read that was refused is
  // retried ONCE, after the wait the server named, when that wait is short: a limiter window
  // ends, and a list or a thread that asked a second too early should not stay empty for it. A
  // read is a GET or a POST marked `readOnly` (the searched lists send their filters in a body).
  // Writes are never replayed — the user chooses to send again — and a retry that is refused
  // again is handed back as the error it is.
  if (isAxiosError(error) && error.response?.status === 429) {
    const original = error.config;
    const waitMs = rateLimitRetryAfterMs(error.response.data);
    if (
      original &&
      isRead(original) &&
      !original._rateLimitRetry &&
      waitMs !== null
    ) {
      original._rateLimitRetry = true;
      await new Promise((resolve) => setTimeout(resolve, waitMs));
      return await apiClient.request(original);
    }
  }

  if (isAxiosError(error) && error.response?.status === 403)
    forgetDraftsOfLostWorkspace(error.response.data, error.config);

  if (isAxiosError(error) && error.response?.status === 401) {
    // Only redirect to login if not already there
    const currentPath = window.location.pathname;
    const isOnAuthPage = AUTH_PAGES.has(currentPath);

    // Before this, EVERY 401 was terminal: sign the user out and send them to /login. That was
    // survivable while the access token lasted seven days. It is not survivable now that it
    // lasts fifteen minutes — the same user would be bounced to the login screen four times an
    // hour, mid-sentence, with a refresh token in their cookie jar that would have renewed the
    // session silently.
    //
    // So a 401 is now a QUESTION ("is this session actually over?") and only the refresh
    // endpoint answers it.
    const revoked = errorCodeOf(error.response.data) === REVOKED;
    const askedAt = Date.now();
    const original = error.config;
    if (original && !isOnAuthPage && !original._sessionRetry && isRefreshable(original.url)) {
      original._sessionRetry = true;
      try {
        await ensureFreshSession();
        return await apiClient.request(original);
      } catch (refreshError) {
        // Refused for RATE, or the server could not answer (it may be waking its database, or the
        // network is not back after a sleep): stay signed in and fail this one request. The next
        // renewal succeeds.
        if (!endsSession(refreshError)) return handleResponseError(refreshError);
        // The session really is over. Fall through to the sign-out below.
      }
    }

    // Someone signed in on this browser while this was out: the answer is about the old login, so
    // only this request fails; the next one carries the new cookies.
    if (!isOnAuthPage && !signedInSince(askedAt)) {
      // The session ran out; the person did not sign out. What they typed stays in this browser
      // for them for 24 hours (nobody else is shown it: authStore.login). Unless the server said
      // the session was REVOKED (here, or in the renewal's own answer: ensureFreshSession).
      if (revoked) forgetDraftsOfRevokedLogin(askedAt);
      signOutHere();
    }
  }

  // 403 HIPAA_MODE_BLOCKED = the server refused something HIPAA mode switches off. One clear message,
  // whatever the caller shows; the error goes on with the same words, and the session stays.
  // A read is asked again by every poll: its message comes at most once a minute. An action always says so.
  if (isHipaaBlocked(error)) {
    if (
      !isRead((error as { config?: MaybeRead }).config) ||
      // Due: the next one is a minute from now.
      (Date.now() >= nextReadNotice && (nextReadNotice = Date.now() + 60_000))
    ) {
      toast.error(HIPAA_OFF_TEXT, { id: HIPAA_OFF_TEXT });
    }
  }

  // 402 = subscription inactive/expired (requireActiveSubscription). Surface a
  // global gate overlay explaining why the app is unavailable + how to renew,
  // instead of leaving the user with silently-failing blank screens. Global
  // admins never receive a 402, so this only gates regular users in an expired org.
  if (isAxiosError(error) && error.response?.status === 402) {
    const data = error.response.data as
      | { error?: string; message?: string; code?: string; canChoosePlan?: unknown }
      | undefined;
    // One 402 is NOT the subscription gate: the wizard's Database step answers 402
    // `MANAGED_DB_NOT_ENTITLED` when a workspace with no active plan picks the managed database (BYODB §3.4).
    // That is a step-level refusal the step renders inline; gating the whole app on it would
    // lock a brand-new signup behind "your subscription is not active" mid-setup.
    // Nor is an AI refusal (AI_REFUSAL_CODES: a used-up Free starter allowance, not in plan, budget
    // paused, …): AI pauses only — mail and agents keep working, so the whole app must not lock
    // behind "your subscription is not active".
    // Nor is a plan-limit refusal (a team, user or channel above the plan): the workspace works.
    if ((!data?.code || !NOT_A_SUBSCRIPTION_GATE.has(data.code)) && !isPlanLimitBody(data)) {
      useSubscriptionGateStore
        .getState()
        .setGated(data?.error ?? data?.message ?? 'Your subscription is not active.', {
          code: data?.code ?? null,
          // Task #8: only an org admin may choose the plan; read as unknown unless a boolean.
          canChoosePlan: typeof data?.canChoosePlan === 'boolean' ? data.canChoosePlan : null,
        });
    }
  }

  // 503 with a DB_* code = the workspace's OWN database is paused (being moved, not answering,
  // suspended — BYODB §3.6). Record it so the banner can say which, instead of every screen
  // reporting a generic "temporarily unavailable".
  if (isAxiosError(error) && error.response?.status === 503) {
    const data = error.response.data as
      | { error?: string; message?: string; code?: unknown }
      | undefined;
    if (isDatabasePauseCode(data?.code)) {
      useDatabaseStatusStore
        .getState()
        .setPaused(
          data.code,
          data?.error ?? data?.message ?? null,
          useAuthStore.getState().selectedOrganizationId
        );
    }
  }

  // Extract error message from response
  if (isAxiosError(error) && error.response?.data) {
    const errorData = error.response.data as { error?: string; message?: string };
    const baseError = error as { message?: string };
    const rawMessage = errorData.error ?? errorData.message ?? baseError.message ?? 'Unknown error';
    const status = error.response.status ?? 0;

    // 5xx errors hide internal details; client errors pass through user-facing messages. A 5xx
    // whose code says its words are written for the person (SHOWN_5XX_CODES) shows them.
    const code = (errorData as { code?: unknown }).code;
    const shown5xx =
      typeof code === 'string' && SHOWN_5XX_CODES.has(code) && typeof errorData.error === 'string';
    const errorMessage =
      status >= 500 && !shown5xx ? 'A server error occurred. Please try again later.' : rawMessage;

    // Name the rejected field ON THE MESSAGE. 37 catch blocks in this app render
    // `err instanceof Error ? err.message : fallback` — SecretField's inline rejection, the
    // three alliance hooks' private `errorMessage`, ConsoleMembers' role toast — and none of
    // them reads the envelope. Appending here reaches all of them at once instead of
    // rewriting each. `data` below keeps the UNTOUCHED body, so a caller that formats from
    // the envelope (`getApiErrorMessage`) appends once, from there, and never twice.
    //
    // 5xx is excluded by construction: `errorMessage` is already the masked string by this
    // point, and putting a field path after it would leak the shape of a body we deliberately
    // refuse to show.
    const displayMessage =
      status >= 500 ? errorMessage : withFailedFields(errorMessage, { data: errorData });

    const enhancedError = new Error(displayMessage) as Error & { status?: number; data?: unknown };
    enhancedError.status = status;
    enhancedError.data = errorData;

    return Promise.reject(enhancedError);
  }

  return Promise.reject(error instanceof Error ? error : new Error(String(error)));
};

/** Code carried on the error (and its `data`) when an API call answered with an HTML page. */
export const HTML_RESPONSE_CODE = 'HTML_INSTEAD_OF_JSON';

/**
 * Response types whose caller asked for something other than JSON. A blob/arraybuffer is an
 * attachment download (its Content-Type is the file's own and may well be text/html), `text` is
 * the email-template preview, which IS an HTML render, and `document` parses markup by design.
 */
const NON_JSON_RESPONSE_TYPES = new Set(['blob', 'arraybuffer', 'text', 'document', 'stream']);

/**
 * A 2xx carrying `text/html` on a JSON call is never an answer from the API: it is the SPA's
 * index.html served by the host's catch-all, which is what a path missing its `/api` prefix (or
 * a request that never reached the backend) gets. Axios hands that string to the caller as
 * `data`, every `data?.data ?? []` reads it as EMPTY, and the screen renders a false
 * "Nothing connected yet" with no error. Turn it into a rejection shaped like every other
 * interceptor error (`status` + `data.error` + `data.code`) so the existing error display says so.
 *
 * Keyed on the header, not the body: a 204/empty response has no Content-Type and passes.
 */
export const rejectHtmlResponse = (response: AxiosResponse): void => {
  const responseType = response.config?.responseType;
  if (responseType && NON_JSON_RESPONSE_TYPES.has(responseType)) return;
  // Response interceptors run after dispatchRequest, which always sets
  // `response.headers = AxiosHeaders.from(...)` (axios lib/core/dispatchRequest.js), so real
  // headers always have `.get`. The optional calls only keep a header-less stub from throwing.
  const headers = response.headers as { get?: (name: string) => unknown } | undefined;
  const raw = headers?.get?.('content-type');
  const contentType = typeof raw === 'string' ? raw.toLowerCase() : '';
  if (!contentType.startsWith('text/html')) return;

  const url = response.config?.url ?? 'unknown path';
  const message =
    `The server answered ${url} with a web page instead of data, so the request did not complete. ` +
    'The request most likely did not reach the API (wrong path or proxy). Please report this.';
  const error = new Error(message) as Error & { status?: number; data?: unknown; code?: string };
  error.name = 'HtmlResponseError';
  error.code = HTML_RESPONSE_CODE;
  error.status = response.status;
  error.data = { error: message, code: HTML_RESPONSE_CODE };
  throw error;
};

/**
 * Every sign-in path — password, org picker, workspace switch, email-verification sign-in, 2FA — answers
 * through the BE's `establishSession`, which reports the access-token lifetime as
 * `data.auth.expiresIn` (and, for native clients, the tokens beside it). Reading it HERE rather
 * than in each auth service keeps "a session just started" in ONE place on this side too; six
 * services each remembering to record it is the drift `establishSession` exists to prevent.
 *
 * Exported for the test, which drives THIS function rather than reaching into axios's handler
 * array — a private shape that type-checks differently under the app tsconfig than the loose one.
 */
export const noteSessionFromResponse = (response: AxiosResponse): AxiosResponse => {
  rejectHtmlResponse(response);
  const body = response.data as { data?: { auth?: { expiresIn?: unknown } } } | undefined;
  const expiresIn = body?.data?.auth?.expiresIn;
  if (typeof expiresIn === 'string') noteSessionIssued(expiresIn);
  clearDatabasePauseOnSuccess(response.config?.url);
  clearScopedLookupsAfterWrite(response.config?.method, response.config?.url);
  return response;
};

/**
 * Routes that answer WITHOUT touching the workspace's database. A 2xx from one of these says
 * nothing about whether the client's Postgres is back, so it must not clear the pause; a 2xx
 * from anything else (the inbox, tickets, contacts…) is exactly the proof that it is.
 */
const DATABASE_PAUSE_EXEMPT_PREFIXES = [
  '/api/health',
  '/api/auth',
  '/api/organizations/onboarding',
  '/api/integrations/database-config',
  '/api/admin',
  '/api/alliances',
  '/api/notifications',
];

export const clearDatabasePauseOnSuccess = (url: string | undefined): void => {
  const store = useDatabaseStatusStore.getState();
  if (!store.paused || !url) return;
  if (DATABASE_PAUSE_EXEMPT_PREFIXES.some((prefix) => url.startsWith(prefix))) return;
  store.clear();
};

// Response interceptor to handle errors
apiClient.interceptors.response.use(noteSessionFromResponse, handleResponseError);
