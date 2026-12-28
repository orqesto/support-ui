/**
 * One bell's "my read failed: re-read it once" rule.
 *
 * The bells read at mount and re-read on a reconnect (SOCKET_RECONNECTED_EVENT). A prompt FIRST
 * connect re-reads nothing: the mount has just read. But a read refused with 500, 429 or a failed
 * session renewal left the bell empty until the next notification or a real reconnect — for
 * ever on a quiet tab. Per bell, not app-wide: one failed bell must not make every view re-read.
 *
 * A failed read is re-read ONCE per failure run: on the first connect when that comes first (or
 * at once, when the socket connected while the read was on its way), else after 10-20 s (spread,
 * so many tabs do not ask together) or the longer wait a 429 names, capped at 5 minutes. Any read
 * that starts or succeeds drops the wait; so does `cancel`. A re-read that fails again waits for
 * a success or a reconnect, so a 429 is never answered with more requests. A cancelled read is
 * not a failure. Only the LATEST read counts: an older one answering late changes nothing.
 */
export type FailedReadRecovery = {
  /** A read of this bell has started; it replaces a waiting re-read. Returns its token. */
  started: () => number;
  /** That read succeeded: the next failure may be recovered again. */
  succeeded: (read: number) => void;
  /** That read failed: `reread` runs now (connected while it was on its way), later, or never. */
  failed: (read: number, error: unknown, reread: () => void) => void;
  /** The socket's first connect (SOCKET_FIRST_CONNECTED_EVENT). `true` = re-read now. */
  firstConnected: () => boolean;
  /** Drop a waiting re-read and ignore the reads started so far (unmount, or a read is coming). */
  cancel: () => void;
};

const MIN_DELAY_MS = 10_000;
const SPREAD_MS = 10_000;
const MAX_NAMED_WAIT_MS = 300_000;

const isCancel = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  (error as { code?: unknown }).code === 'ERR_CANCELED';

/**
 * The wait a refusal names, in ms (0 = none). The api-client hands back the body as `data` and
 * drops the response headers, so this reads the body's `retryAfter` (the wait the api-client's
 * own 429 retry reads): seconds, or an HTTP date.
 */
const namedWaitMs = (error: unknown): number => {
  const value = (error as { data?: { retryAfter?: unknown } } | null)?.data?.retryAfter;
  const seconds = Number(value);
  const wait = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(String(value)) - Date.now();
  return Math.min(wait, MAX_NAMED_WAIT_MS) || 0;
};

export const createFailedReadRecovery = (): FailedReadRecovery => {
  let latest = 0;
  let inFlight = false;
  let lastFailed = false;
  let connectedWhileInFlight = false;
  let spent = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const take = (): boolean => {
    clearTimeout(timer);
    if (spent) return false;
    spent = true;
    return true;
  };
  return {
    started: () => {
      clearTimeout(timer);
      inFlight = true;
      return ++latest;
    },
    succeeded: (read) => {
      if (read !== latest) return;
      inFlight = false;
      lastFailed = false;
      connectedWhileInFlight = false;
      spent = false;
    },
    failed: (read, error, reread) => {
      if (read !== latest) return;
      inFlight = false;
      if (isCancel(error)) {
        connectedWhileInFlight = false;
        return;
      }
      lastFailed = true;
      if (connectedWhileInFlight) {
        connectedWhileInFlight = false;
        if (take()) reread();
        return;
      }
      if (spent) return;
      timer = setTimeout(
        () => {
          if (take()) reread();
        },
        Math.max(MIN_DELAY_MS + Math.random() * SPREAD_MS, namedWaitMs(error))
      );
    },
    firstConnected: () => {
      if (inFlight) {
        connectedWhileInFlight = true;
        return false;
      }
      return lastFailed && take();
    },
    cancel: () => {
      clearTimeout(timer);
      latest += 1;
    },
  };
};
