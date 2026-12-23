/**
 * How the inbox list is fetched, and why it is not a GET.
 *
 * 🔒 The filter set is not safe to put in a request line. `receivedAt` is a
 * CORRESPONDENT'S email address and `search` is whatever the agent typed — routinely a
 * customer's name, order number or address. In a query string both end up in the browser
 * address bar, in history, in every shared or saved link, in the `Referer` of the next
 * click, and in the standard access log, which records the full request line. A POST body
 * is in none of those.
 */
import { apiClient } from '@/lib/api-client';
import { routeIsMissing } from '@/services/searchPost';

/**
 * Whether this backend has `POST /api/messages/threads/search`.
 *
 * `null` until the first attempt, then latched. Without the memo every list read on an
 * older backend would pay a failed POST before its GET, which is the inbox's hottest
 * path. Reset per page load, which is also when a deploy could have changed the answer.
 */
let threadsSearchSupported: boolean | null = null;

/** Test seam — the memo is module state, and a suite must be able to start clean. */
export const resetThreadsSearchSupport = (): void => {
  threadsSearchSupported = null;
};

export type ThreadsRequest = {
  filters: Record<string, string>;
  page: number;
  limit: number;
  sortOrder?: 'asc' | 'desc';
  sortBy: string;
  /** Aborts the request when a newer list read replaces it (a search typed further). */
  signal?: AbortSignal;
  /**
   * The backend's search time limit may cut this read (the answer then says `search.deadline`
   * and its rows may carry unread details). Set only by the reads that say a result may be
   * incomplete: the thread list (which also offers "Load all results") and its "Also found in
   * other views" check (OutsideViewMatches). Every other read of a typed search (board,
   * counters, pickers, probes, any future caller) sends `fullSearch` and gets the whole answer,
   * as before the time limit existed.
   */
  allowDeadline?: boolean;
  /**
   * "Load all results": no request time limit for this read even where `allowDeadline` (the
   * backend's per-read limits stay).
   */
  fullSearch?: boolean;
};

/**
 * Whether this read asks the backend to drop its search time limit (`fullSearch`). Only a typed
 * search has that limit — the backend's own rule (inTypedSearchRequest: a non-blank `search`) —
 * so any other read is sent exactly as before, without the key. A backend without the time
 * limit ignores the key: it reads its known fields by name.
 */
export const sendsFullSearch = ({
  filters,
  allowDeadline = false,
  fullSearch = false,
}: Pick<ThreadsRequest, 'filters' | 'allowDeadline' | 'fullSearch'>): boolean =>
  typeof filters.search === 'string' &&
  filters.search.trim().length > 0 &&
  (fullSearch || !allowDeadline);

export const fetchThreads = async <T>({
  filters,
  page,
  limit,
  sortOrder,
  sortBy,
  signal,
  allowDeadline,
  fullSearch,
}: ThreadsRequest): Promise<T> => {
  const full = sendsFullSearch({ filters, allowDeadline, fullSearch });
  if (threadsSearchSupported !== false) {
    try {
      const response = await apiClient.post<T>(
        '/api/messages/threads/search',
        {
          ...filters,
          page,
          limit,
          ...(sortOrder ? { sortOrder } : {}),
          ...(sortBy !== 'time' ? { sortBy } : {}),
          ...(full ? { fullSearch: true } : {}),
        },
        { signal, readOnly: true }
      );
      threadsSearchSupported = true;
      return response.data;
    } catch (err) {
      // Only a MISSING route falls back. Anything else — a 400, a 500, a dropped
      // connection — is a real failure and must surface, or a broken query quietly
      // reruns as a different one and the agent is shown a plausible wrong list.
      if (!routeIsMissing(err)) throw err;
      threadsSearchSupported = false;
    }
  }

  // Fallback for a backend that predates the route. This repo deploys on merge while the
  // backend ships on a tag, so that window is real and the inbox must not depend on
  // deploy ordering.
  //
  // ⚠️ `receivedAt` goes back into the query string here, deliberately. A backend without
  // this route also cannot read the header, so withholding the value would not protect
  // anything — it would silently drop the filter and show a WIDER list as though it were
  // filtered. A wrong answer presented as right is worse than the exposure this avoids,
  // and the exposure ends when the tag ships.
  const params = new URLSearchParams({
    ...filters,
    page: page.toString(),
    limit: limit.toString(),
  });
  if (sortOrder) params.append('sortOrder', sortOrder);
  if (sortBy !== 'time') params.append('sortBy', sortBy);
  if (full) params.append('fullSearch', '1');

  const response = await apiClient.get<T>(`/api/messages/threads?${params.toString()}`, {
    signal,
    ...(filters.receivedAt ? { headers: { 'X-Filter-Received-At': filters.receivedAt } } : {}),
  });
  return response.data;
};

/**
 * Whether this backend has `POST /api/messages/threads/board` — latched like the search route.
 * The board then falls back to one search per column, as it did before the route existed.
 */
let threadBoardSupported: boolean | null = null;

/** Test seam, as `resetThreadsSearchSupport`. */
export const resetThreadBoardSupport = (): void => {
  threadBoardSupported = null;
};

export type ThreadBoardRequest = {
  /** Filters every column and count shares. */
  filters: Record<string, string>;
  columns: Array<{
    id: string;
    filters: Record<string, string>;
    sortBy?: string;
    sortOrder?: 'asc' | 'desc';
    limit: number;
    /** Every page the column has open, so a refresh keeps "Load more" and the scroll. */
    pages: number;
  }>;
  /** Count only: the answer carries the pagination (and `scope` when asked), never rows. */
  counts: Array<{ id: string; filters: Record<string, string> }>;
};

/**
 * The whole board in one request. `null` when the backend predates the route (it deploys on a
 * tag, this repo on merge): the caller then reads the board the old way.
 */
export const fetchThreadBoard = async <T>(request: ThreadBoardRequest): Promise<T | null> => {
  if (threadBoardSupported === false) return null;
  try {
    const response = await apiClient.post<T>('/api/messages/threads/board', request, {
      readOnly: true,
    });
    threadBoardSupported = true;
    return response.data;
  } catch (err) {
    // Only a MISSING route falls back; anything else is a real failure (see fetchThreads).
    if (!routeIsMissing(err)) throw err;
    threadBoardSupported = false;
    return null;
  }
};
