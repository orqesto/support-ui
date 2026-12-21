import { useCallback, useRef, type MutableRefObject } from 'react';
import { useCoalescedRefresh } from '@/hooks/useCoalescedRefresh';
import type { MessageThread } from '@/services/message.service';
import type { MessagesDisplayMode } from '@/types';
import { refreshForServerEvent, type ServerChangeEvent } from '../components/serverEventRefresh';
import type { FilterState } from '../stores/messagesStore';
import { useSocketReconnected } from './useSocketReconnected';
import type { useMessagesData } from './useMessagesData';

type Data = ReturnType<typeof useMessagesData>;

/**
 * A split bulk run (100 threads per request, bulkBatches.ts) sends one `conversation:updated` per
 * request (`action: 'bulk_<action>'`), a batch every few seconds: each cost every open Threads page
 * a full re-read (list, counts, board) when its 5 s window closed — ten for a 1,000-thread run, per
 * tab (release audit 2026-12-21, LOW-4). A bulk echo that follows another within
 * BULK_ECHO_FOLLOWS_MS is the same run's next batch: it joins a window of BULK_ECHO_WINDOW_MS. The
 * first one (a run of 100 or fewer is only that) and every other event keep the 5 s window, and
 * any of them re-reads the pending echoes too. An echo carries its run's id (`runId`): only an echo
 * of the SAME run counts as its next batch (each run's last echo is kept, so two runs that
 * interleave both coalesce), and another person's run that starts meanwhile is shown after the
 * usual 5 s. An echo with no run id (an older backend, or an app with no `crypto.randomUUID`)
 * follows any bulk echo, as before.
 */
export const BULK_ECHO_FOLLOWS_MS = 60_000;
export const BULK_ECHO_WINDOW_MS = 30_000;
/** A bulk run's echo, with its run's id when the backend sends one; null for any other event. */
const bulkEchoOf = (
  event: ServerChangeEvent,
  payload: unknown
): { runId: string | null } | null => {
  if (event !== 'conversation:updated' || !payload || typeof payload !== 'object') return null;
  const { action, runId } = payload as { action?: unknown; runId?: unknown };
  if (typeof action !== 'string' || !action.startsWith('bulk_')) return null;
  return { runId: typeof runId === 'string' ? runId : null };
};

/** Which window an event joins, and the catch-up after a socket reconnect. Moved unchanged from MessagesPage. */
export const useServerEventRouting = ({
  displayMode,
  messagesPagination,
  filters,
  threads,
  pendingEventsRef,
  flushServerEvents,
  applyServerEvents,
}: {
  displayMode: MessagesDisplayMode;
  messagesPagination: Data['messagesPagination'];
  filters: FilterState;
  threads: MessageThread[];
  pendingEventsRef: MutableRefObject<{ newMail: boolean; changed: boolean; counts: boolean }>;
  flushServerEvents: () => void;
  applyServerEvents: () => void;
}) => {
  // Read at the event, so the rule sees the rows and filters on screen when it arrived.
  const shownViewRef = useRef({
    displayMode,
    page: messagesPagination.page,
    filters,
    rows: threads,
  });
  shownViewRef.current = { displayMode, page: messagesPagination.page, filters, rows: threads };
  const flushBulkEchoes = useCoalescedRefresh(applyServerEvents, BULK_ECHO_WINDOW_MS);
  /** The last bulk echo's time, and each run's (by its id): runs that interleave each coalesce. */
  const lastBulkEchoAt = useRef<number | null>(null);
  const lastEchoOfRun = useRef(new Map<string, number>());
  const refreshFromServerEvent = useCallback(
    (event: ServerChangeEvent, payload?: unknown) => {
      if (refreshForServerEvent(event, payload, shownViewRef.current) === 'list')
        pendingEventsRef.current.changed = true;
      else pendingEventsRef.current.counts = true;
      const echo = bulkEchoOf(event, payload);
      if (echo) {
        const now = Date.now();
        const runs = lastEchoOfRun.current;
        for (const [runId, at] of runs) if (now - at >= BULK_ECHO_FOLLOWS_MS) runs.delete(runId);
        const previous = echo.runId === null ? lastBulkEchoAt.current : runs.get(echo.runId);
        const follows =
          previous !== null && previous !== undefined && now - previous < BULK_ECHO_FOLLOWS_MS;
        lastBulkEchoAt.current = now;
        if (echo.runId !== null) runs.set(echo.runId, now);
        if (follows) {
          flushBulkEchoes();
          return;
        }
      }
      flushServerEvents();
    },
    [flushServerEvents, flushBulkEchoes, pendingEventsRef]
  );
  /*
    The socket came back after a drop: every event sent meanwhile is lost. Re-read the list, the
    counts and the board once, now — not a window later — or when the tab is next shown. The
    open thread catches up on its own (MessageDetail).
  */
  useSocketReconnected(
    useCallback(() => {
      pendingEventsRef.current.changed = true;
      if (document.visibilityState === 'hidden') flushServerEvents();
      else applyServerEvents();
    }, [applyServerEvents, flushServerEvents, pendingEventsRef])
  );
  return refreshFromServerEvent;
};
