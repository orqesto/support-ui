import { io, type Socket } from 'socket.io-client';
import { loginPathFor } from '@/lib/postLoginRedirect';
import { noteLoginEnded } from '@/lib/unsentDrafts';
import { API_BASE_URL } from './config';
import { endsSession, ensureFreshSession, refreshRetryInMs } from '@/lib/api-client';
import { backendUnreachableSince } from '@/lib/backendReachability';
import { logger } from '@/lib/logger';
import { onUserIdleChange, isUserIdle, whenUserActive } from '@/lib/userIdle';
import { writeTabWorkspace } from '@/lib/tabWorkspace';
import { forgetRememberedSearches } from '@/lib/searchMemory';
import { forgetAllOpenTabs } from '@/lib/openTabsStorage';
import { logoutClearsProcessingPanels } from '@/stores/processingPanelStore';
import { SOCKET_FIRST_CONNECTED_EVENT, SOCKET_RECONNECTED_EVENT } from '@/lib/socketEvents';

type EventCallback = (data: unknown) => void;

let socket: Socket | null = null;
let connectionCount = 0;
let disconnectTimeout: ReturnType<typeof setTimeout> | null = null;
const eventListeners: Map<string, Set<EventCallback>> = new Map();
// The single broadcast wrapper attached per event name. Kept so unsubscribe can remove
// EXACTLY this listener via socket.off(event, wrapper). A bare socket.off(event) would also
// strip socket.io's reserved listeners for the same name — notably the internal 'connect'
// handler (registered in getSocket) that re-joins org rooms after a reconnect.
const eventWrappers: Map<string, EventCallback> = new Map();
const activeOrgRooms: Set<number> = new Set();
/**
 * Whether the one-shot "refresh and retry the handshake" recovery has been spent since the last
 * successful connect. Reset on `connect`, so a long-lived socket can recover from every access-
 * token expiry it crosses — but a session that is genuinely revoked terminates on the second
 * refusal instead of looping refresh forever.
 */
let authRecoveryUsed = false;

/**
 * The pending "reconnect once renewal may be tried again" after a refusal for rate. Cancelled on
 * every teardown: it belongs to the socket that failed, and must not fire into a signed-out tab or
 * nudge the next socket (after an org switch or a new sign-in) mid-way through its own recovery.
 */
let recoveryTimer: ReturnType<typeof setTimeout> | null = null;
const cancelSocketRecovery = () => {
  if (recoveryTimer) {
    clearTimeout(recoveryTimer);
    recoveryTimer = null;
  }
  // The recovery belonged to the socket being torn down. Left spent, the NEXT socket's first
  // expired-token refusal would skip renewal and sign the user out — the very sign-out a refusal
  // for rate must not cause.
  authRecoveryUsed = false;
};

/**
 * The views' re-read after a reconnect (SOCKET_RECONNECTED_EVENT) is spread and rationed. A
 * backend restart or deploy reconnects every agent's tab in the same second; each re-read is the
 * list, the board, the counts and the open thread. So each tab waits a random 0–5 s first, and
 * re-reads at most once per 30 s however often a flapping link reconnects.
 */
export const RECONNECT_RESYNC_JITTER_MS = 5_000;
export const RECONNECT_RESYNC_MIN_INTERVAL_MS = 30_000;
/**
 * A FIRST connect this long after the socket was made counts as a reconnect too: the views read
 * at mount, and everything the server sent before the socket joined its rooms was lost — a
 * backend that was down while the page loaded, a socket that took this long to get through. A
 * prompt first connect re-reads nothing (the mount has just read; re-reading there sent the bell
 * lists twice on every page load, measured on a customer's deployment 2026-12-24).
 */
export const LATE_FIRST_CONNECT_MS = 30_000;
let lastReconnectResyncAt = Number.NEGATIVE_INFINITY;
let reconnectResyncTimer: ReturnType<typeof setTimeout> | null = null;
const scheduleReconnectResync = () => {
  // One already waiting covers this reconnect too.
  if (reconnectResyncTimer !== null) return;
  // Sooner than the interval allows: WAIT for it, never drop it — a reconnect inside the interval
  // (a flapping link) lost what was sent while it was down, and dropping its re-read left the views
  // missing those events until the next one.
  const wait = Math.max(0, lastReconnectResyncAt + RECONNECT_RESYNC_MIN_INTERVAL_MS - Date.now());
  lastReconnectResyncAt = Date.now() + wait;
  reconnectResyncTimer = setTimeout(
    () => {
      reconnectResyncTimer = null;
      eventListeners.get(SOCKET_RECONNECTED_EVENT)?.forEach((listener) => listener(undefined));
    },
    wait + Math.random() * RECONNECT_RESYNC_JITTER_MS
  );
};
const cancelReconnectResync = () => {
  if (reconnectResyncTimer !== null) clearTimeout(reconnectResyncTimer);
  reconnectResyncTimer = null;
};

/**
 * The terminal sign-out (a refused socket renewal): tear the socket down, clear what the next
 * person on this tab must not inherit, and send the user to the login screen.
 */
export const endSessionAndRedirect = () => {
  cancelSocketRecovery();
  socket?.disconnect();
  // A re-read pending for the socket torn down is not for the next one.
  cancelReconnectResync();
  socket = null;
  connectionCount = 0;
  activeOrgRooms.clear();
  authRecoveryUsed = false;
  localStorage.removeItem('auth-storage');
  // This sign-out skips authStore.logout: what it clears for the next person must go here too —
  // remembered searches and the processing panels' closed runs/problems (round-6 review).
  forgetRememberedSearches();
  // The session ran out; nobody signed out. What was typed stays 24 hours for the same person
  // (and is removed when someone else signs in: authStore.login).
  noteLoginEnded();
  forgetAllOpenTabs();
  logoutClearsProcessingPanels();
  writeTabWorkspace(null);
  window.location.href = loginPathFor(window.location);
};

// Attach the one broadcast listener for `event` to the current socket and remember it so it
// can be removed precisely later.
const attachBroadcastWrapper = (event: string) => {
  if (!socket) return;
  const wrapper: EventCallback = (data: unknown) => {
    logger.debug(`📧 Event received: ${event}`, data);
    const callbacks = eventListeners.get(event);
    if (callbacks) {
      logger.info(`  ↳ Broadcasting to ${callbacks.size} subscriber(s)`);
      callbacks.forEach((cb) => cb(data));
    }
  };
  eventWrappers.set(event, wrapper);
  socket.on(event, wrapper);
};

const RETRY_MAX_MS = 5_000;
const IDLE_RETRY_MAX_MS = 60_000;

/** While the server is down an idle tab tries once a minute, and at once when the person is back. */
const slowRetriesWhileIdle = (made: Socket): void => {
  const pace = (idle: boolean) =>
    made.io?.reconnectionDelayMax?.(idle ? IDLE_RETRY_MAX_MS : RETRY_MAX_MS);
  pace(isUserIdle());
  onUserIdleChange((idle) => {
    if (socket !== made) return;
    pace(idle);
    // `active`: it is trying. A socket we closed ourselves stays closed. `connect()` alone would
    // leave a pending retry where it is, up to a minute away.
    if (!idle && made.active && !made.connected) {
      made.disconnect();
      made.connect();
    }
  });
};

/**
 * A server with an automatic sign-out closes a socket whose session ran out (its
 * idleSessionWatch). The tab can be signed in all the same: another tab that switched workspace
 * began a new session, and this tab's socket still named the old one, which nobody renews any
 * more. socket.io does not reconnect after a close by the server, so that tab had no live
 * updates until it was loaded again. With such a server (lib/idleSignOut.ts says so) the socket
 * connects again, once: a session that really ended is refused at the handshake and goes the
 * `connect_error` way below. A socket the server closes again within a minute is left closed.
 * Without the limit nothing changes: a close by the server is a revoked session, as before.
 */
let reconnectAfterServerCut = false;
export const reconnectSocketAfterServerCut = (on: boolean): void => {
  reconnectAfterServerCut = on;
};
const SERVER_CUT_RECONNECT_MIN_MS = 60_000;

export const getSocket = (): Socket => {
  // Clear any pending disconnect
  if (disconnectTimeout) {
    clearTimeout(disconnectTimeout);
    disconnectTimeout = null;
  }

  if (!socket) {
    logger.info('🔌 Creating new WebSocket connection');
    socket = io(API_BASE_URL, {
      withCredentials: true,
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionAttempts: Infinity,
    });

    slowRetriesWhileIdle(socket);

    // Re-attach any event listeners that survived a socket reset
    for (const event of eventListeners.keys()) {
      attachBroadcastWrapper(event);
    }

    // Per socket: its first connect is the start, every later one a reconnect (see below).
    let connectedBefore = false;
    let connectedAt: number | null = null;
    const createdAt = Date.now();
    socket.on('connect', () => {
      logger.info('✅ WebSocket connected', socket?.id);
      connectedAt = Date.now();
      // A first connect re-reads too when it is late, or when a request failed to reach the backend
      // since this socket was made: the views' mount reads then found nothing to show.
      const reconnected =
        connectedBefore ||
        Date.now() - createdAt >= LATE_FIRST_CONNECT_MS ||
        backendUnreachableSince(createdAt);
      connectedBefore = true;
      // A handshake got through, so whatever was wrong with our credentials is fixed. Arm the
      // one-shot recovery again for the NEXT expiry — a socket that lives for hours will cross
      // more than one 15-minute access-token boundary.
      authRecoveryUsed = false;
      // Re-join all active organization rooms after (re)connect
      for (const orgId of activeOrgRooms) {
        logger.info(`🏢 Re-joining organization room after connect: org-${orgId}`);
        socket?.emit('join-organization', orgId);
      }
      // Events sent while the socket was down never arrive: tell the views to re-read once —
      // spread and rationed (scheduleReconnectResync). Local only — the server never sends it.
      if (reconnected) {
        scheduleReconnectResync();
        return;
      }
      // A prompt first connect: only a view whose own read FAILED re-reads (failedReadRecovery),
      // at once, as the raw first connect did — not the views whose mount read succeeded.
      const firstConnected = eventListeners.get(SOCKET_FIRST_CONNECTED_EVENT);
      firstConnected?.forEach((listener) => listener(undefined));
    });

    const made = socket;
    socket.on('disconnect', (reason) => {
      logger.info('❌ WebSocket disconnected:', reason);
      if (reason !== 'io server disconnect' || !reconnectAfterServerCut) return;
      const lastedMs = connectedAt === null ? 0 : Date.now() - connectedAt;
      // Torn down or replaced meanwhile, or closed again right after it connected: left closed.
      if (socket !== made || lastedMs < SERVER_CUT_RECONNECT_MIN_MS) return;
      logger.info('🔌 Closed by the server — connecting again once');
      made.connect();
    });

    socket.on('connect_error', (err) => {
      const msg = err?.message ?? '';
      if (
        !msg.includes('Session has been invalidated') &&
        !msg.includes('Invalid or expired token') &&
        !msg.includes('Authentication required')
      ) {
        return;
      }

      // ⚠️ A rejected handshake is NOT proof the session is over — it is the same mistake the
      // api-client used to make with 401s, in the one place nobody looked. The handshake reads
      // the access cookie, which now lasts fifteen minutes; a socket that drops and reconnects
      // after that boundary is refused for an EXPIRED token while a perfectly good refresh token
      // sits in the cookie jar. Signing the user out there would bounce them to /login every
      // time their laptop woke from sleep.
      //
      // So: try to renew once, then reconnect. `ensureFreshSession` is the same single-flight
      // queue the HTTP path uses, so this cannot race an in-progress refresh into a reuse
      // detection.
      if (!authRecoveryUsed) {
        authRecoveryUsed = true;
        logger.info('🔒 WS auth rejected — renewing the session before giving up');
        // Stop the reconnect storm while the refresh is in flight; socket.io would otherwise
        // retry every second and burn the one recovery attempt on a cookie that has not
        // changed yet.
        socket?.disconnect();
        const failed = socket;
        // An idle tab renews nothing; it reconnects when the person is back.
        const renewed = isUserIdle()
          ? whenUserActive().then(ensureFreshSession)
          : ensureFreshSession();
        void renewed.then(
          () => {
            // Torn down or replaced while renewing: the next socket connects on its own.
            if (!failed || socket !== failed) return;
            logger.info('🔓 Session renewed — reconnecting the WebSocket');
            failed.connect();
          },
          (err: unknown) =>
            afterRefusedRenewal(err, {
              retry: () => {
                // Torn down or replaced while we waited: this recovery is not for that socket.
                if (!failed || socket !== failed) return;
                authRecoveryUsed = false;
                failed.connect();
              },
              endSession: endSessionAndRedirect,
            })
        );
        return;
      }

      // Refreshed and still refused: the session really is revoked or expired.
      logger.info('🔒 WS auth rejected after a refresh — clearing session and redirecting');
      endSessionAndRedirect();
    });
  }

  connectionCount++;
  logger.info(`📊 Active connections: ${connectionCount}`);

  return socket;
};

/**
 * The socket's renewal failed. Refused for RATE (429, or this tab's cool-down after one), no answer
 * or a 5xx say nothing about the session — signing out there sent people to a login page the same
 * limit then refused. Reconnect once renewal may be tried again; any other refusal ends the session.
 */
export const afterRefusedRenewal = (
  err: unknown,
  actions: { retry: () => void; endSession: () => void }
): 'retry' | 'ended' => {
  if (!endsSession(err)) {
    logger.info('⏳ Session renewal not possible now — reconnecting the WebSocket after the wait');
    cancelSocketRecovery();
    recoveryTimer = setTimeout(
      () => {
        recoveryTimer = null;
        if (isUserIdle()) void whenUserActive().then(actions.retry);
        else actions.retry();
      },
      Math.max(refreshRetryInMs(), 5_000)
    );
    return 'retry';
  }
  actions.endSession();
  return 'ended';
};

// Subscribe to events (with automatic deduplication)
export const subscribeToEvent = (event: string, callback: EventCallback) => {
  if (!socket) {
    logger.warn(
      `subscribeToEvent called for '${event}' but socket is not yet acquired — call getSocket() first`
    );
    return;
  }

  if (!eventListeners.has(event)) {
    eventListeners.set(event, new Set());
    // Add the single broadcast listener to the socket (tracked so it can be removed precisely)
    attachBroadcastWrapper(event);
    logger.info(`🎧 Subscribed to event: ${event}`);
  }

  eventListeners.get(event)?.add(callback);
  logger.info(`📝 Added callback for ${event} (${eventListeners.get(event)?.size} total)`);
};

// Unsubscribe from events
export const unsubscribeFromEvent = (event: string, callback: EventCallback) => {
  const callbacks = eventListeners.get(event);
  if (callbacks) {
    callbacks.delete(callback);
    logger.info(`🗑️  Removed callback for ${event} (${callbacks.size} remaining)`);

    // Clean up if no more callbacks. Remove ONLY our broadcast wrapper — a bare
    // socket.off(event) would also delete socket.io's internal listeners for reserved
    // events (notably the 'connect' handler that re-joins org rooms after a reconnect).
    if (callbacks.size === 0) {
      const wrapper = eventWrappers.get(event);
      if (wrapper) {
        socket?.off(event, wrapper);
      }
      eventWrappers.delete(event);
      eventListeners.delete(event);
      logger.info(`🔇 Unsubscribed from event: ${event}`);
    }
  }
};

export const releaseSocket = () => {
  connectionCount = Math.max(0, connectionCount - 1);
  logger.info(`📊 Active connections: ${connectionCount}`);

  // Debounce disconnect so the socket survives a no-subscriber gap. Between app pages there is
  // none any more: the app shell (<Layout> in AppShellRoute) stays mounted above the router
  // <Outlet>, so the refcount never hits 0 on those clicks. The gap remains when moving between
  // the app shell and the console shells (AdminShell/WorkspaceShell), where a lazy chunk's
  // Suspense fallback can outlast a 1s window — 5s spans a navigation + chunk load.
  const DISCONNECT_DEBOUNCE_MS = 5000;
  if (connectionCount <= 0 && socket) {
    logger.info(`⏳ Scheduling disconnect in ${DISCONNECT_DEBOUNCE_MS / 1000}s...`);
    disconnectTimeout = setTimeout(() => {
      if (connectionCount <= 0 && socket) {
        logger.info('🔌 Disconnecting WebSocket (no active users)');
        cancelSocketRecovery();
        socket.disconnect();
        // A re-read pending for the socket torn down is not for the next one.
        cancelReconnectResync();
        socket = null;
        connectionCount = 0;
        activeOrgRooms.clear();
        eventListeners.clear();
        eventWrappers.clear();
      } else {
        logger.info('✅ Disconnect cancelled - components reconnected');
      }
    }, DISCONNECT_DEBOUNCE_MS);
  }
};

export const forceDisconnect = () => {
  cancelSocketRecovery();
  if (disconnectTimeout) {
    clearTimeout(disconnectTimeout);
    disconnectTimeout = null;
  }
  if (socket) {
    logger.info('🔌 Force disconnecting WebSocket');
    socket.disconnect();
    // A re-read pending for the socket torn down is not for the next one.
    cancelReconnectResync();
    socket = null;
    connectionCount = 0;
    activeOrgRooms.clear();
    eventListeners.clear();
    eventWrappers.clear();
  }
};

// Join organization-specific room for targeted event delivery
// Tracks the room and automatically re-joins on reconnect
export const joinOrganizationRoom = (organizationId: number) => {
  activeOrgRooms.add(organizationId);
  if (socket?.connected) {
    logger.info(`🏢 Joining organization room: org-${organizationId}`);
    socket.emit('join-organization', organizationId);
  } else {
    logger.info(`🏢 Queued organization room join (will join on connect): org-${organizationId}`);
  }
};

// Leave organization room
export const leaveOrganizationRoom = (organizationId: number) => {
  activeOrgRooms.delete(organizationId);
  if (socket?.connected) {
    logger.info(`🚪 Leaving organization room: org-${organizationId}`);
    socket.emit('leave-organization', organizationId);
  }
};
