/**
 * One bell's "my read failed: re-read once when the socket connects" rule.
 *
 * The bells read at mount and re-read on a reconnect (SOCKET_RECONNECTED_EVENT). A prompt FIRST
 * connect re-reads nothing: the mount has just read. But a mount read refused with 500, 429 or a
 * failed session renewal left the bell empty until the next notification or a real reconnect.
 * Per bell, not app-wide: one failed bell must not make every view re-read.
 *
 * One re-read per failure run: a re-read that fails again waits for a success (any read) or a
 * reconnect, so a 429 is never answered with more requests. A cancelled read is not a failure.
 */
export type FailedReadRecovery = {
  /** A read of this bell has started. */
  started: () => void;
  /** It succeeded: the next failure may be recovered again. */
  succeeded: () => void;
  /** It failed. `true` = re-read now (the socket connected while this read was on its way). */
  failed: (error: unknown) => boolean;
  /** The socket's first connect (SOCKET_FIRST_CONNECTED_EVENT). `true` = re-read now. */
  firstConnected: () => boolean;
};

const isCancel = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  (error as { code?: unknown }).code === 'ERR_CANCELED';

export const createFailedReadRecovery = (): FailedReadRecovery => {
  let inFlight = false;
  let lastFailed = false;
  let connectedWhileInFlight = false;
  let spent = false;
  const take = (): boolean => {
    if (spent) return false;
    spent = true;
    return true;
  };
  return {
    started: () => {
      inFlight = true;
    },
    succeeded: () => {
      inFlight = false;
      lastFailed = false;
      connectedWhileInFlight = false;
      spent = false;
    },
    failed: (error) => {
      inFlight = false;
      if (isCancel(error)) {
        connectedWhileInFlight = false;
        return false;
      }
      lastFailed = true;
      if (!connectedWhileInFlight) return false;
      connectedWhileInFlight = false;
      return take();
    },
    firstConnected: () => {
      if (inFlight) {
        connectedWhileInFlight = true;
        return false;
      }
      return lastFailed && take();
    },
  };
};
