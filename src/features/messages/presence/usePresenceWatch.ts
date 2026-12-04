/**
 * Who else is on these threads (spec §5.1, §7), and — when the caller passes the composer — this
 * tab's own state, reported to the server. One hook for both: a thread or ticket view passes
 * `reporterInput` (the ticket view passes VIEWER_ONLY_REPORTER); a global admin never reports.
 *
 * - `available` is true only after a successful watch ack; it drops on a failed or timed-out ack
 *   and on a disconnect, and comes back with the re-watch on reconnect. Unavailable ⇒ the caller
 *   renders nothing.
 * - Watch stores nothing on the server: after each ack this tab's state is sent for every watched
 *   thread, then on each change (≤ 1/s per thread) and every `heartbeatMs` — through the
 *   presenceArbiter, which sends the strongest state any part of the page wants per thread.
 * - The server answers with survivor ids (`mapped`, after a merge); events use those ids.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  getSocket,
  releaseSocket,
  subscribeToEvent,
  unsubscribeFromEvent,
} from '@/lib/socketManager';
import { SOCKET_RECONNECTED_EVENT } from '@/lib/socketEvents';
import { useUserIdle } from '@/hooks/useUserIdle';
import { useAuthStore } from '@/stores/authStore';
import { eventConcerns } from '../hooks/useConversationStatusRefresh';
import { presenceClient, rateRetryDelay, WATCH_BATCH_SIZE } from './presenceClient';
import {
  PRESENCE_STATE_RANK,
  type PresenceSettings,
  type PresenceState,
  type PresenceThreadEvent,
  type PresenceViewer,
} from './presence.types';
import { presenceArbiter } from './presenceArbiter';
import { usePresenceReporter, type PresenceReporterInput } from './usePresenceReporter';
import { publishWatch } from './watchRegistry';

export { STATE_MIN_GAP_MS } from './presenceArbiter';

/**
 * A failed watch is tried again after these waits, then left until the next reconnect or id
 * change. A rate refusal (`reason: 'rate'`) is not counted here: it is asked again after the
 * server's `retryAfterMs` for as long as it takes, so fast triage never leaves the thread the
 * agent settles on without presence. The first watch of a fresh page often fails: socket.io sends emits buffered before the
 * connect BEFORE the socket manager's join-organization, and the server answers `{ok:false}`
 * until the socket is in its workspace.
 */
export const WATCH_RETRY_MS = [2_000, 5_000, 10_000];
/**
 * After a disconnect the hook re-watches on the socket's own `connect` (spread over this window),
 * not only on SOCKET_RECONNECTED_EVENT: the socket manager raises that one at most once per 30 s,
 * so a second drop inside 30 s would leave presence dead for as long as the view stays open.
 */
export const RECONNECT_REWATCH_JITTER_MS = 1_000;

export interface PresenceWatchResult {
  available: boolean;
  /**
   * The server refused the watch for its per-socket cap (`watch_cap`): not retried, and
   * `available` stays false. The caller may say "presence for the latest 50 of N threads".
   */
  capped: boolean;
  /** Other agents only, one entry per agent across all ids: strongest state, earliest since. */
  viewers: PresenceViewer[];
  settings: PresenceSettings | null;
}

const NO_IDS: number[] = [];

const unique = (ids: number[]): number[] => [...new Set(ids)];

const mergeViewers = (
  threads: Record<number, PresenceViewer[]>,
  myId: number | undefined
): PresenceViewer[] => {
  const byUser = new Map<number, PresenceViewer>();
  for (const list of Object.values(threads)) {
    for (const viewer of list) {
      if (viewer.userId === myId) continue;
      const seen = byUser.get(viewer.userId);
      if (!seen) {
        byUser.set(viewer.userId, { ...viewer });
        continue;
      }
      const state =
        PRESENCE_STATE_RANK[viewer.state] > PRESENCE_STATE_RANK[seen.state]
          ? viewer.state
          : seen.state;
      const since = Date.parse(viewer.since) < Date.parse(seen.since) ? viewer.since : seen.since;
      byUser.set(viewer.userId, { userId: viewer.userId, state, since });
    }
  }
  return [...byUser.values()].sort(
    (left, right) => Date.parse(left.since) - Date.parse(right.since) || left.userId - right.userId
  );
};

export const usePresenceWatch = (
  openIds: number[],
  reporterInput?: PresenceReporterInput
): PresenceWatchResult => {
  // Nobody uses this tab: it leaves its threads (others stop seeing this person there, the server
  // stops re-checking), and joins them again at the first input.
  const idle = useUserIdle();
  const conversationIds = idle ? NO_IDS : openIds;
  const myId = useAuthStore((store) => store.user?.id);
  const [available, setAvailable] = useState(false);
  const [capped, setCapped] = useState(false);
  const [settings, setSettings] = useState<PresenceSettings | null>(null);
  /** Viewer lists per watched survivor id, as the server sent them (me included). */
  const [threads, setThreads] = useState<Record<number, PresenceViewer[]>>({});

  const state = usePresenceReporter(reporterInput, settings);
  const availableRef = useRef(available);
  availableRef.current = available;

  /** The requested ids, as the caller passes them now. */
  const wanted = useRef<number[]>([]);
  /** requested id → survivor id, from the acks. */
  const survivorOf = useRef(new Map<number, number>());
  /** Bumped on disconnect and unmount: an ack that answers an older generation is ignored. */
  const generation = useRef(0);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryCount = useRef(0);
  /** A retry waiting out a rate refusal: an id change does not ask sooner (it would be refused). */
  const rateWait = useRef(false);
  /** The last watch answered with a refusal (or timed out): its ids may not be watched. */
  const lastWatchFailed = useRef(false);
  /** A disconnect happened and no re-watch ran since: the next raw `connect` re-watches. */
  const awaitingConnect = useRef(false);
  const connectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Successful watch acks so far (published: a reporter re-sends its state on each). */
  const ackSeq = useRef(0);

  const survivors = useCallback(
    (): number[] => unique(wanted.current.flatMap((id) => survivorOf.current.get(id) ?? [])),
    []
  );

  /** Drop survivors no wanted id maps to any more: unwatch them and forget their viewers. */
  const release = useCallback(
    (candidates: number[]) => {
      const keep = new Set(survivors());
      const gone = unique(candidates).filter((id) => !keep.has(id));
      if (gone.length === 0) return;
      presenceClient.unwatch(gone);
      setThreads((prev) => {
        const next = { ...prev };
        for (const id of gone) delete next[id];
        return next;
      });
    },
    [survivors]
  );

  const watchIds = useCallback(
    async (ids: number[]) => {
      if (ids.length === 0) return;
      const gen = generation.current;
      const batches: number[][] = [];
      for (let start = 0; start < ids.length; start += WATCH_BATCH_SIZE) {
        batches.push(ids.slice(start, start + WATCH_BATCH_SIZE));
      }
      const acks = await Promise.all(batches.map((batch) => presenceClient.watch(batch)));
      if (gen !== generation.current) return;

      const stillWanted = new Set(wanted.current);
      const fresh: number[] = [];
      const replaced: number[] = [];
      const orphans: number[] = [];
      const lists: Record<number, PresenceViewer[]> = {};
      let failed = false;
      let capHit = false;
      let rateDelay: number | null = null;
      for (const ack of acks) {
        const delay = rateRetryDelay(ack);
        if (delay !== null) rateDelay = Math.max(rateDelay ?? 0, delay);
        // An ack from another workspace (a switch still in flight) is no answer for this one.
        if (!ack.ok || ack.organizationId !== useAuthStore.getState().selectedOrganizationId) {
          failed = true;
          if (!ack.ok && ack.reason === 'watch_cap') capHit = true;
          continue;
        }
        setSettings(ack.settings);
        for (const [requested, survivor] of Object.entries(ack.mapped)) {
          const requestedId = Number(requested);
          if (!stillWanted.has(requestedId)) {
            orphans.push(survivor); // dropped by the caller while the ack was on its way
            continue;
          }
          const before = survivorOf.current.get(requestedId);
          if (before !== undefined && before !== survivor) replaced.push(before);
          survivorOf.current.set(requestedId, survivor);
          fresh.push(survivor);
        }
        for (const [id, list] of Object.entries(ack.viewers)) {
          if (fresh.includes(Number(id))) lists[Number(id)] = list;
        }
      }
      release([...orphans, ...replaced]);
      setThreads((prev) => ({ ...prev, ...lists }));
      setCapped(capHit);
      lastWatchFailed.current = failed;
      if (failed) {
        setAvailable(false);
        const retryLater = (wait: number) => {
          retryTimer.current = setTimeout(() => {
            retryTimer.current = null;
            rateWait.current = false;
            void watchIds(wanted.current);
          }, wait);
        };
        if (rateDelay !== null && !capHit) {
          // Asked too often: wait as long as the server says, outside the retry budget.
          if (retryTimer.current !== null) clearTimeout(retryTimer.current);
          rateWait.current = true;
          retryLater(rateDelay);
        } else if (!capHit && retryCount.current < WATCH_RETRY_MS.length) {
          // The cap does not lift by asking again: no retry for it.
          if (retryTimer.current === null) retryLater(WATCH_RETRY_MS[retryCount.current++]);
        }
      } else {
        retryCount.current = 0;
        ackSeq.current += 1;
        setAvailable(true);
      }
    },
    [release]
  );

  const rewatchAll = useCallback(() => {
    if (retryTimer.current !== null) clearTimeout(retryTimer.current);
    retryTimer.current = null;
    rateWait.current = false;
    if (connectTimer.current !== null) clearTimeout(connectTimer.current);
    connectTimer.current = null;
    awaitingConnect.current = false;
    retryCount.current = 0;
    void watchIds(wanted.current);
  }, [watchIds]);

  // Server events, subscribed once; the unmount unwatches everything.
  useEffect(() => {
    getSocket();
    // The same Map/Set objects for the hook's life (only cleared), named here for the cleanup.
    const survivorMap = survivorOf.current;
    const onThread = (data: unknown) => {
      const event = data as PresenceThreadEvent | null;
      if (!event || !Array.isArray(event.viewers)) return;
      if (event.organizationId !== useAuthStore.getState().selectedOrganizationId) return;
      if (!survivors().includes(event.conversationId)) return;
      setThreads((prev) => ({ ...prev, [event.conversationId]: event.viewers }));
    };
    const onDisconnect = () => {
      // The server dropped this socket's watches and states: all of it comes back with the
      // re-watch on reconnect.
      generation.current += 1;
      for (const timer of [retryTimer.current, connectTimer.current]) {
        if (timer !== null) clearTimeout(timer);
      }
      retryTimer.current = null;
      connectTimer.current = null;
      rateWait.current = false;
      awaitingConnect.current = true;
      lastWatchFailed.current = true; // the server forgot every watch of this socket
      presenceArbiter.forgetSent();
      setAvailable(false);
      setThreads({});
    };
    // The socket is back. The server answers {ok:false} until join-organization lands; the
    // 2/5/10 s retry covers that.
    const onConnect = () => {
      if (!awaitingConnect.current || connectTimer.current !== null) return;
      connectTimer.current = setTimeout(() => {
        connectTimer.current = null;
        if (awaitingConnect.current) rewatchAll();
      }, Math.random() * RECONNECT_REWATCH_JITTER_MS);
    };
    // Usually already done by `connect`; still needed when this tab missed it (a dropped
    // re-watch, an unavailable view).
    const onReconnected = () => {
      if (!availableRef.current) rewatchAll();
    };
    const onUpdated = (data: unknown) => {
      if ((data as { action?: unknown } | null)?.action !== 'merge') return;
      const ours = [...wanted.current, ...survivors()];
      if (ours.some((id) => eventConcerns(data, id))) rewatchAll();
    };
    subscribeToEvent('presence:thread', onThread);
    subscribeToEvent('disconnect', onDisconnect);
    subscribeToEvent('connect', onConnect);
    subscribeToEvent(SOCKET_RECONNECTED_EVENT, onReconnected);
    subscribeToEvent('conversation:updated', onUpdated);
    return () => {
      unsubscribeFromEvent('presence:thread', onThread);
      unsubscribeFromEvent('disconnect', onDisconnect);
      unsubscribeFromEvent('connect', onConnect);
      unsubscribeFromEvent(SOCKET_RECONNECTED_EVENT, onReconnected);
      unsubscribeFromEvent('conversation:updated', onUpdated);
      generation.current += 1;
      for (const timer of [retryTimer.current, connectTimer.current]) {
        if (timer !== null) clearTimeout(timer);
      }
      retryTimer.current = null;
      connectTimer.current = null;
      rateWait.current = false;
      awaitingConnect.current = false;
      // Ids the server never mapped (no ack yet) are unwatched as they were asked.
      presenceClient.unwatch(unique(wanted.current.map((id) => survivorMap.get(id) ?? id)));
      // Reset, so a remount (StrictMode) watches from scratch.
      wanted.current = [];
      survivorMap.clear();
      releaseSocket();
    };
  }, [survivors, rewatchAll]);

  // The caller's ids: unwatch what was dropped, watch what is new.
  const idsKey = unique(conversationIds)
    .sort((left, right) => left - right)
    .join(',');
  useEffect(() => {
    const next = idsKey === '' ? [] : idsKey.split(',').map(Number);
    const before = wanted.current;
    const nextSet = new Set(next);
    const beforeSet = new Set(before);
    const removed = before.filter((id) => !nextSet.has(id));
    const added = next.filter((id) => !beforeSet.has(id));
    wanted.current = next;
    if (removed.length > 0) {
      const candidates = removed.map((id) => survivorOf.current.get(id) ?? id);
      for (const id of removed) survivorOf.current.delete(id);
      release(candidates);
    }
    // A new id set earns a fresh retry budget. After a failed watch (or with one pending) the
    // whole set is asked again — a smaller set may now fit under the cap. Inside a rate wait
    // nothing is asked: the pending retry watches whatever is wanted when it fires.
    retryCount.current = 0;
    if (rateWait.current) return;
    if (lastWatchFailed.current || retryTimer.current !== null) {
      if (retryTimer.current !== null) clearTimeout(retryTimer.current);
      retryTimer.current = null;
      void watchIds(next);
    } else void watchIds(added);
  }, [idsKey, release, watchIds]);

  // A closed tab or a reload never unmounts React, so the cleanup above never runs: without this
  // the server learns of the leave only from the socket ping timeout (~30 s of a ghost viewer).
  // `pagehide` covers close, reload and navigating away; unwatch is fire-and-forget.
  useEffect(() => {
    if (idsKey === '') return undefined;
    const onPageHide = () => {
      presenceClient.unwatch(unique(wanted.current.map((id) => survivorOf.current.get(id) ?? id)));
    };
    window.addEventListener('pagehide', onPageHide);
    return () => window.removeEventListener('pagehide', onPageHide);
  }, [idsKey]);

  // What this tab watches now (for a composer that reports without watching, usePresenceReport),
  // and the state this view wants on those threads (the arbiter sends the strongest of all).
  const [owner] = useState(() => ({}));
  const sentAckSeq = useRef(0);
  const heartbeatMs = settings?.heartbeatMs;
  useEffect(() => {
    const mapped = new Map<number, number>();
    if (available) {
      for (const id of wanted.current) {
        const survivor = survivorOf.current.get(id);
        if (survivor !== undefined) mapped.set(id, survivor);
      }
    }
    publishWatch(owner, { survivorOf: mapped, settings, ackSeq: ackSeq.current });
    const wants = new Map<number, PresenceState>();
    if (state !== null) for (const survivor of mapped.values()) wants.set(survivor, state);
    presenceArbiter.setWants(owner, wants, heartbeatMs);
    // Acknowledged again (a re-watch after a merge): the server wants the states again.
    if (available && ackSeq.current !== sentAckSeq.current) {
      sentAckSeq.current = ackSeq.current;
      presenceArbiter.resend([...new Set(mapped.values())]);
    }
    // `threads` changes with every ack and every dropped id: the survivors may have moved.
  }, [owner, available, settings, threads, idsKey, state, heartbeatMs]);
  // Unwatched first, so the arbiter does not send "viewing" to a thread that is going away.
  useEffect(
    () => () => {
      publishWatch(owner, null);
      presenceArbiter.setWants(owner, null);
    },
    [owner]
  );

  const viewers = useMemo(
    () => (available ? mergeViewers(threads, myId) : []),
    [available, threads, myId]
  );
  return { available, capped, viewers, settings };
};
