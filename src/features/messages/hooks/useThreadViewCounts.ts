import { useEffect, useMemo, useState } from 'react';
import { logger } from '@/lib/logger';
import { counterTotal, type Count } from '@/lib/listTotals';
import { messageService } from '@/services/message.service';
import type { FilterState } from '@/features/messages/stores/messagesStore';
import { threadApiFilters } from './threadApiFilters';
import { useDepartmentContextKey } from '@/hooks/useDepartmentContextKey';

/** One count to take: the filters a click lands on, under a name to read it back by. */
export type ThreadCountRequest = { key: string; filters: FilterState };

/** Several pills change together (a filter edit); their counts are asked for once, a beat later. */
const COUNT_DEBOUNCE_MS = 250;

/**
 * How long the counts batch gathers after its first ask. Not "the same tick": two hooks mounted in
 * one page load can run their debounce timers a few ms apart, and each would then send its own
 * board request again.
 */
export const COUNT_GATHER_MS = 25;

/** The board answers at most this many counts per request (backend MAX_COUNTS). */
const BOARD_COUNTS_PER_REQUEST = 12;

type AskedCount = { key: string; params: Record<string, string> };
type CountEntry = readonly [string, Count | undefined];

/** The old way, one list request per pill: a backend without the board route. */
const countOneByOne = (asked: AskedCount[]): Promise<CountEntry[]> =>
  Promise.all(
    asked.map(async ({ key, params }) => {
      try {
        const response = await messageService.getThreads(
          Object.keys(params).length > 0 ? params : undefined,
          1,
          1
        );
        // A cut-short total is not a count to print on a pill; a capped one is "at least".
        return [key, response.success ? counterTotal(response.pagination) : undefined] as const;
      } catch (error) {
        logger.error(`Failed to count the "${key}" view:`, error);
        return [key, undefined] as const;
      }
    })
  );

/**
 * Every pill in one request (12 a request): the board's count-only entries answer with the same
 * pagination the list request does — the threads page sent one list request per pill, five or
 * more on every open (staging, 2026-10-30). `null` from the board = a backend without the route.
 */
const countChunk = async (chunk: AskedCount[]): Promise<CountEntry[]> => {
  let board: Awaited<ReturnType<typeof messageService.getThreadBoard>>;
  try {
    board = await messageService.getThreadBoard({
      filters: {},
      columns: [],
      // Ids by position: a view's name can be long or repeat across chunks; the board takes
      // 1–40 characters, unique per request, and refuses the whole request otherwise.
      counts: chunk.map(({ params }, idx) => ({ id: `v${idx}`, filters: params })),
    });
  } catch (error) {
    logger.error('Failed to count the views:', error);
    return chunk.map(({ key }) => [key, undefined] as const);
  }
  if (board === null) return countOneByOne(chunk);
  return chunk.map(
    ({ key }, idx) => [key, counterTotal(board.counts?.[`v${idx}`]?.pagination)] as const
  );
};

/** Chunks go out together, as the per-pill requests did: a second chunk does not wait for the first. */
const countViews = async (asked: AskedCount[]): Promise<CountEntry[]> => {
  const chunks: AskedCount[][] = [];
  for (let start = 0; start < asked.length; start += BOARD_COUNTS_PER_REQUEST) {
    chunks.push(asked.slice(start, start + BOARD_COUNTS_PER_REQUEST));
  }
  return (await Promise.all(chunks.map(countChunk))).flat();
};

type CountWaiter = { asked: AskedCount[]; resolve: (entries: CountEntry[]) => void };
let pendingCounts: CountWaiter[] | null = null;
let gatherTimer: ReturnType<typeof setTimeout> | null = null;

const dropBatch = () => {
  if (gatherTimer !== null) clearTimeout(gatherTimer);
  gatherTimer = null;
  pendingCounts = null;
};

const flushCounts = () => {
  const waiters = pendingCounts ?? [];
  gatherTimer = null;
  pendingCounts = null;
  if (waiters.length === 0) return;
  // One entry per distinct filter set: two pills (or a pill and a lane) asking the same count
  // share one answer.
  const slotOf = new Map<string, string>();
  const distinct: AskedCount[] = [];
  for (const waiter of waiters) {
    for (const { params } of waiter.asked) {
      const shape = JSON.stringify(params);
      if (slotOf.has(shape)) continue;
      const slot = String(distinct.length);
      slotOf.set(shape, slot);
      distinct.push({ key: slot, params });
    }
  }
  const answer = (entries: CountEntry[]) => {
    const bySlot = new Map(entries);
    for (const waiter of waiters) {
      waiter.resolve(
        waiter.asked.map(
          ({ key, params }) => [key, bySlot.get(slotOf.get(JSON.stringify(params)) ?? '')] as const
        )
      );
    }
  };
  countViews(distinct).then(answer, () => answer([]));
};

/**
 * The counts every hook asks for within COUNT_GATHER_MS, in ONE board request (12 a request). The lane
 * counts and the view pills are two hooks; each sent its own board request 250 ms after the page
 * opened — two requests at the same moment on every load (measured on a customer's deployment,
 * 2026-12-24). Same idea as notificationsByKind.service.
 */
const countViewsTogether = (
  asked: AskedCount[]
): { answer: Promise<CountEntry[]>; withdraw: () => void } => {
  let withdraw = () => {};
  const answer = new Promise<CountEntry[]>((resolve) => {
    if (!pendingCounts) {
      pendingCounts = [];
      gatherTimer = setTimeout(flushCounts, COUNT_GATHER_MS);
    }
    const batch = pendingCounts;
    const waiter: CountWaiter = { asked, resolve };
    batch.push(waiter);
    // A hook that unmounted or re-asked before the batch went out leaves it: its views are not
    // counted, and a batch nobody waits for any more is not sent. Once the batch has gone out (or
    // was reset) there is nothing to take back; the hook drops the answer itself.
    withdraw = () => {
      const at = batch.indexOf(waiter);
      if (pendingCounts !== batch || at < 0) return;
      batch.splice(at, 1);
      if (batch.length === 0) dropBatch();
    };
  });
  return { answer, withdraw };
};

/** Tests only: drop a batch not yet sent, and its timer. */
export const resetViewCountBatchForTests = (): void => {
  dropBatch();
};

/**
 * How many threads each view pill would show (Threads v4).
 *
 * ⛔ A count is the `pagination.total` of the SAME request the list makes when the pill is
 * clicked — `threadApiFilters` on the filters the click lands on, at `limit=1`, the way the
 * dashboard and the board already count. A separate count query would drift from the list it
 * names; this one cannot, so a pill never says 12 over a list of 9 (team scope included: the
 * request carries the same department header as the list).
 *
 * `undefined` while a count is unknown (loading, failed, cut short by the time limit) — the pill
 * then shows no number rather than a wrong one. A search counted to the backend's cap comes back
 * `{ atLeast }` and the pill says `10,000+` (owner 2026-10-29).
 */
export const useThreadViewCounts = (
  requests: ThreadCountRequest[],
  /** Bumped whenever the list itself is re-read (new mail, a refresh), so the counts follow. */
  refreshKey: unknown,
  enabled = true
): Record<string, Count | undefined> => {
  const deptKey = useDepartmentContextKey();
  const [counts, setCounts] = useState<Record<string, Count | undefined>>({});
  // The requests as API parameters — what is actually asked, and what decides re-asking.
  const asked = useMemo(
    () =>
      requests.map((request) => ({
        key: request.key,
        params: threadApiFilters(request.filters, false),
      })),
    [requests]
  );
  const askedKey = JSON.stringify(asked);

  useEffect(() => {
    if (!enabled || asked.length === 0) return undefined;
    let cancelled = false;
    let withdraw = () => {};
    const timer = setTimeout(() => {
      const batch = countViewsTogether(asked);
      withdraw = batch.withdraw;
      void batch.answer.then((entries) => {
        if (!cancelled) setCounts(Object.fromEntries(entries));
      });
    }, COUNT_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      withdraw();
    };
    // `asked` is read through its key: a new array with the same requests must not re-ask.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [askedKey, refreshKey, deptKey, enabled]);

  return counts;
};
