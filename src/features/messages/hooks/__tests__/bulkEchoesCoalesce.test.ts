/**
 * A split bulk run (100 threads per request) sends one `conversation:updated` per request, a batch
 * every few seconds. Each one cost every open Threads page a full re-read (list, counts, board) once
 * its 5 s window closed (release audit 2026-12-21, LOW-4): a 1,000-thread resolve, ten re-reads per
 * tab. The echoes that follow a bulk echo join a longer window; the first one, and every other
 * event, keep the 5 s window. Same shape as MessagesPage's wiring. Invented data.
 */
import { act, renderHook } from '@testing-library/react';
import { useCallback, useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SERVER_EVENT_REFRESH_MS, useCoalescedRefresh } from '@/hooks/useCoalescedRefresh';
import type { ServerChangeEvent } from '../../components/serverEventRefresh';

vi.mock('@/lib/socketManager', () => ({
  getSocket: vi.fn(),
  releaseSocket: vi.fn(),
  subscribeToEvent: vi.fn(),
  unsubscribeFromEvent: vi.fn(),
}));
const { useServerEventRouting } = await import('../useServerEventRouting');

/** The page's re-reads of the list (and with it counts and board). */
let rereads = 0;
const mountPage = () =>
  renderHook(() => {
    const pendingEventsRef = useRef({ newMail: false, changed: false, counts: false });
    const applyServerEvents = useCallback(() => {
      const pending = pendingEventsRef.current;
      pendingEventsRef.current = { newMail: false, changed: false, counts: false };
      if (pending.changed) rereads += 1;
    }, []);
    const flushServerEvents = useCoalescedRefresh(applyServerEvents);
    return useServerEventRouting({
      displayMode: 'threads',
      messagesPagination: { page: 1 } as never,
      filters: {} as never,
      threads: [],
      pendingEventsRef,
      flushServerEvents,
      applyServerEvents,
    });
  });
const bulkEcho = { conversationId: 7001, status: 'resolved', action: 'bulk_resolve' };
const send = (
  page: ReturnType<typeof mountPage>,
  payload: unknown,
  event: ServerChangeEvent = 'conversation:updated'
) => act(() => page.result.current(event, payload));
const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

beforeEach(() => {
  rereads = 0;
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe("a split bulk run's echoes", () => {
  it('ten echoes six seconds apart cost at most three re-reads, and the last batch is shown', () => {
    const page = mountPage();
    for (let batch = 0; batch < 10; batch += 1) {
      send(page, bulkEcho);
      wait(6000);
    }
    wait(60_000);
    expect(rereads).toBeGreaterThanOrEqual(1);
    expect(rereads).toBeLessThanOrEqual(3);
    // Nothing is left pending: the last echo was re-read.
    const before = rereads;
    wait(120_000);
    expect(rereads).toBe(before);
  });

  it('CONTROL: one bulk echo alone (a run of 100 or fewer) re-reads after the usual 5 s', () => {
    const page = mountPage();
    send(page, bulkEcho);
    wait(SERVER_EVENT_REFRESH_MS);
    expect(rereads).toBe(1);
  });

  it('CONTROL: another event during a bulk run keeps the usual 5 s', () => {
    const page = mountPage();
    send(page, bulkEcho);
    wait(6000);
    expect(rereads).toBe(1);
    send(page, bulkEcho); // the next batch: it may wait longer
    wait(1000);
    send(page, { conversationId: 7002, status: 'open', action: 'assign' });
    wait(SERVER_EVENT_REFRESH_MS);
    expect(rereads).toBe(2);
  });

  // The echo carries its run's id (backend follow-up of this audit): only the SAME run's next
  // batch waits longer. Another person's run that starts meanwhile is shown after the usual 5 s.
  it("another run's echo (another run id) keeps the usual 5 s", () => {
    const page = mountPage();
    send(page, { ...bulkEcho, runId: 'run-a' });
    wait(6000);
    expect(rereads).toBe(1);
    send(page, { ...bulkEcho, runId: 'run-b' });
    wait(SERVER_EVENT_REFRESH_MS);
    expect(rereads).toBe(2);
  });

  it('CONTROL: the same run’s next batch (same run id) waits longer', () => {
    const page = mountPage();
    send(page, { ...bulkEcho, runId: 'run-a' });
    wait(6000);
    send(page, { ...bulkEcho, runId: 'run-a' });
    wait(SERVER_EVENT_REFRESH_MS);
    expect(rereads).toBe(1);
  });

  it('an echo with no run id (an app with no randomUUID, an older backend) follows a run’s echo', () => {
    const page = mountPage();
    send(page, { ...bulkEcho, runId: 'run-a' });
    wait(6000);
    send(page, bulkEcho);
    wait(SERVER_EVENT_REFRESH_MS);
    expect(rereads).toBe(1);
  });

  it('two runs that interleave (A, B, A) each keep their longer window', () => {
    const page = mountPage();
    send(page, { ...bulkEcho, runId: 'run-a' });
    send(page, { ...bulkEcho, runId: 'run-b' });
    wait(6000);
    expect(rereads).toBe(1);
    send(page, { ...bulkEcho, runId: 'run-a' });
    wait(SERVER_EVENT_REFRESH_MS);
    expect(rereads).toBe(1);
  });
});
