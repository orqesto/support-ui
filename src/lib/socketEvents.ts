/**
 * A LOCAL event the socket manager raises when the socket connects AGAIN after it had been
 * connected (a dropped network, a laptop waking, a renewed session) — never on its first connect.
 * While it was down, every server event was lost; a listener re-reads what it shows.
 *
 * Its own module, not socketManager: tests mock socketManager whole, and a listener subscribes to
 * this name through the ordinary `subscribeToEvent`.
 */
export const SOCKET_RECONNECTED_EVENT = 'app:socket-reconnected';

/**
 * A LOCAL event the socket manager raises on a socket's FIRST connect when that connect is not
 * counted as a reconnect (prompt, and no request found the backend unreachable before it). A view
 * whose own read FAILED re-reads once here; a view whose read succeeded ignores it, so a page
 * load does not read everything twice. A late or "backend was down" first connect raises
 * SOCKET_RECONNECTED_EVENT instead, never both.
 */
export const SOCKET_FIRST_CONNECTED_EVENT = 'app:socket-first-connected';
