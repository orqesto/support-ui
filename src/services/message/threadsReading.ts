import type {
  MessageThread,
  RawThreadsBody,
  RowDetail,
  SearchMatch,
  SearchReading,
  ThreadsResponse,
} from './message.types';
import { normalizeThreadSignals } from './threadSignals';

/**
 * The thread list ran out of time (backend search plan step 3½): the page or the count was
 * stopped. `getThreads` throws it for every caller except the thread list, which says so on
 * screen (`allowTimedOut`). A board column, a counter, merge candidates or the new-threads probe
 * must never read an unfinished answer as "empty" or as a number: their error paths keep what
 * they showed, or show nothing.
 */
export class ListTimedOutError extends Error {
  constructor() {
    super('The thread list took too long and was stopped. Try again, or narrow it with a filter.');
    this.name = 'ListTimedOutError';
  }
}

/** The row details the backend may leave unread (pageDetailReads.ts); anything else is dropped. */
const ROW_DETAILS: readonly RowDetail[] = ['assignees', 'tickets', 'labels', 'content'];

/**
 * The reading as sent. Every field may be absent: the frontend deploys before the backend tag,
 * so an older backend sends no `search`, or one without `cutShort`.
 */
export const normalizeSearchReading = (raw: unknown): SearchReading | null => {
  if (!raw || typeof raw !== 'object') return null;
  const reading = raw as {
    terms?: unknown;
    asPhrase?: unknown;
    cutShort?: unknown;
    timedOut?: unknown;
    rankedWithin?: unknown;
    deadline?: unknown;
    detailsMissing?: unknown;
  };
  if (!Array.isArray(reading.terms) || typeof reading.asPhrase !== 'boolean') return null;
  const detailsMissing = Array.isArray(reading.detailsMissing)
    ? ROW_DETAILS.filter((detail) => (reading.detailsMissing as unknown[]).includes(detail))
    : [];
  return {
    terms: reading.terms.filter((term): term is string => typeof term === 'string'),
    asPhrase: reading.asPhrase,
    cutShort: Array.isArray(reading.cutShort)
      ? reading.cutShort.filter((term): term is string => typeof term === 'string')
      : [],
    timedOut: reading.timedOut === true,
    rankedWithin:
      typeof reading.rankedWithin === 'number' && reading.rankedWithin > 0
        ? reading.rankedWithin
        : null,
    // A detail left unread IS a cut: the answer is never "whole", whatever `deadline` says, so
    // the cache's rule for a cut page (never replayed) covers it too.
    deadline: reading.deadline === true || detailsMissing.length > 0,
    // Only when something is missing, as the backend sends it: an answer without it is unchanged.
    ...(detailsMissing.length > 0 ? { detailsMissing } : {}),
  };
};

const SEARCH_MATCH_FIELDS: readonly SearchMatch['field'][] = [
  'reference',
  'subject',
  'people',
  'body',
  'note',
];

/** Absent (an older backend), null (no search) and anything malformed all read as null. */
export const normalizeSearchMatch = (raw: unknown): SearchMatch | null => {
  if (!raw || typeof raw !== 'object') return null;
  const match = raw as { field?: unknown; snippet?: unknown };
  if (!SEARCH_MATCH_FIELDS.includes(match.field as SearchMatch['field'])) return null;
  const field = match.field as SearchMatch['field'];
  return typeof match.snippet === 'string' && match.snippet.trim() !== ''
    ? { field, snippet: match.snippet }
    : { field };
};

/** One list answer as every caller reads it — normalised, and refused when it did not finish. */
export const readThreadsBody = (
  response: RawThreadsBody,
  allowTimedOut: boolean
): ThreadsResponse => {
  // Normalised HERE, so no caller can read the raw shape (CLAUDE.md: version skew).
  const rows: unknown = response.data;
  const search = normalizeSearchReading(response.search);
  const unfinished =
    response.timedOut === true ||
    search?.timedOut === true ||
    response.pagination?.countTimedOut === true;
  if (unfinished && !allowTimedOut) throw new ListTimedOutError();
  const missing = search?.detailsMissing ?? [];
  return {
    ...response,
    ...(Array.isArray(rows)
      ? {
          data: rows.map((row: MessageThread & { searchMatch?: unknown }) => {
            // Each row carries what was NOT read, so it stays unknown wherever the row goes
            // (cache, board, a patched copy). A spam-log card reads its body with the page and
            // has no assignee, ticket or label: the cut never touches it.
            const unknownHere = missing.length > 0 && !String(row.threadId).startsWith('spamlog_');
            return {
              ...row,
              latestMessage: normalizeThreadSignals(row.latestMessage),
              latestIncomingMessage: normalizeThreadSignals(row.latestIncomingMessage),
              searchMatch: normalizeSearchMatch(row.searchMatch),
              ...(unknownHere ? { detailsMissing: [...missing] } : {}),
            };
          }) as unknown as ThreadsResponse['data'],
        }
      : {}),
    search,
  };
};
