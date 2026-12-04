import { useEffect, useRef } from 'react';
import { isUserIdle, onUserIdleChange, workMayPoll } from '@/lib/userIdle';

export type PollingOptions = {
  /** Run `tick` when polling starts, not only after the first interval. Default true. */
  immediate?: boolean;
  /** Keep polling while the tab is hidden. Default false. */
  whenHidden?: boolean;
  /**
   * Progress of work the person started (an import, an upload being processed, a send): goes on
   * while the tab is idle, for at most WORK_WHILE_IDLE_LIMIT_MS. Its requests must carry
   * `duringIdle: true`, or the request gate (lib/idleGate) holds them. Default false.
   */
  work?: boolean;
};

/**
 * Runs `tick` now and every `intervalMs` while `enabled`, paused while the tab is hidden or idle
 * (nobody touched it for 10 minutes) and run once more when it comes back. A tab nobody looks at
 * polling every 15 s for hours helps nobody, and keeps the database awake.
 *
 * "Now" means when polling starts or `tick` changes (a new thing to ask) — NOT when only the
 * interval changes: a panel moving between its on-screen and off-screen pace asked twice in a row
 * every time (FE audit pass 4, L2).
 */
export const useVisiblePolling = (
  tick: () => void,
  enabled: boolean,
  intervalMs: number,
  { immediate = true, whenHidden = false, work = false }: PollingOptions = {}
) => {
  const last = useRef<{ tick: (() => void) | null; enabled: boolean }>({
    tick: null,
    enabled: false,
  });
  useEffect(() => {
    const askNow = last.current.tick !== tick || !last.current.enabled;
    last.current = { tick, enabled };
    if (!enabled) return;
    const mayRun = () =>
      (whenHidden || document.visibilityState === 'visible') &&
      (work ? workMayPoll() : !isUserIdle());
    let intervalId: number | null = null;
    const stopPolling = () => {
      if (intervalId === null) return;
      window.clearInterval(intervalId);
      intervalId = null;
    };
    const startPolling = () => {
      if (intervalId !== null) return;
      intervalId = window.setInterval(() => {
        // Asked again on every beat: after a sleep this may run before anything said "idle".
        if (mayRun()) tick();
        else stopPolling();
      }, intervalMs);
    };
    /** The tab was hidden, shown, became idle or came back. */
    const onChange = () => {
      if (!mayRun()) stopPolling();
      else if (intervalId === null) {
        startPolling();
        tick();
      }
    };
    if (mayRun()) {
      if (askNow && immediate) tick();
      startPolling();
    }
    document.addEventListener('visibilitychange', onChange);
    const stopIdle = onUserIdleChange(onChange);
    return () => {
      stopPolling();
      document.removeEventListener('visibilitychange', onChange);
      stopIdle();
    };
  }, [tick, enabled, intervalMs, immediate, whenHidden, work]);
};
