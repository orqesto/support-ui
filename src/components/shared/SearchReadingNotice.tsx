import { useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import type { RowDetail, SearchReading } from '@/services/message.service';

/**
 * What the list should say about HOW the search was read, when it matters to the answer.
 *
 * Each case is a backend bound that bit, and a bound must report that it bit: without these
 * lines a short or empty list reads as "that is everything", which it may not be.
 * - asPhrase: more words than the backend matches one by one, so it matched them as one phrase.
 * - cutShort: a term no word starts with was searched INSIDE words and that search hit its time
 *   or size limit. On a timeout NONE of its matches are in the list, so the wording does not say
 *   "some".
 * - timedOut (backend search plan step 3½): the list itself ran out of time and came back
 *   empty. That is "not finished", never "no match". `listTimedOut` is the same for a list with
 *   no search typed. `elsewhere`: the matches the count of the OTHER views found (list scope,
 *   hidden) — then the search did find threads, and the notice says where instead of "that does
 *   not mean nothing matches" over an empty list (a customer's workspace, 2026-11-02).
 * - rankedWithin (step 3½d): so many threads matched that the best matches were put first among
 *   the newest N only; older ones follow newest first. Nothing is missing — only the order.
 * - deadline: the request's time limit cut part of the answer (planning, count, scope or
 *   snippets), so it may be incomplete; `detailsMissing` names the row details it left unread. `onLoadAll` asks the same search again without the limit;
 *   the full answer carries no `deadline` and the line goes. An older backend never sends it.
 *   When the limit cut the PAGE itself (`timedOut` AND `deadline`), the timed-out notice offers
 *   "Load all results" too: without it the limit left a dead end. A list stopped by the older
 *   per-read limits only (no `deadline`: the limit off, or the read was already `fullSearch`)
 *   keeps no button — asking again without the limit would not help.
 */
export const SearchReadingNotice = ({
  reading,
  listTimedOut = false,
  elsewhere = 0,
  onLoadAll,
}: {
  reading: SearchReading | null;
  /** "Load all results": the same search without the request time limit (thread list only). */
  onLoadAll?: () => Promise<void> | void;
  listTimedOut?: boolean;
  /** Matching threads counted outside this view (hiddenKnown of the list scope). */
  elsewhere?: number;
}) => {
  if (!reading) {
    return listTimedOut ? (
      <Alert variant="warning">
        This list took too long to load and was stopped. Refresh to try again, or narrow it with a
        filter (team, status or date).
      </Alert>
    ) : null;
  }
  // The request time limit cut this list's page (not the older per-read limits): "Load all" helps.
  const cutByLimit = reading.timedOut && reading.deadline === true && onLoadAll !== undefined;
  if (reading.timedOut && elsewhere > 0) {
    return (
      <Alert
        variant="warning"
        {...(cutByLimit ? { role: 'status' as const, label: 'Search not finished' } : {})}
      >
        This view's search did not finish in time, so its threads are not listed. The search found{' '}
        {elsewhere === 1
          ? '1 matching thread in another view'
          : `${elsewhere.toLocaleString()} matching threads in other views`}{' '}
        — open <b>Not shown</b> above to go to {elsewhere === 1 ? 'it' : 'them'}.
        {cutByLimit && (
          <div className="mt-2">
            <LoadAllButton onLoadAll={onLoadAll} />
          </div>
        )}
      </Alert>
    );
  }
  if (cutByLimit) {
    return (
      <Alert variant="warning" role="status" label="No threads loaded">
        <div className="flex flex-wrap gap-3 justify-between items-center">
          <span>
            This search stopped at its time limit before any thread loaded. That does not mean
            nothing matches. Load all results to search without the limit, or add another word or a
            filter (team, status or date).
          </span>
          <LoadAllButton onLoadAll={onLoadAll} />
        </div>
      </Alert>
    );
  }
  if (reading.timedOut) {
    return (
      <Alert variant="warning">
        This search took too long and was stopped, so no threads are shown. That does not mean
        nothing matches. Add another word, or narrow it with a filter (team, status or date).
      </Alert>
    );
  }
  return (
    <>
      {reading.deadline === true && (
        <IncompleteNotice onLoadAll={onLoadAll} detailsMissing={reading.detailsMissing ?? []} />
      )}
      {reading.asPhrase && (
        <Alert variant="info">
          Searched as one exact phrase — more than 8 words. Use fewer words to match them in any
          order.
        </Alert>
      )}
      {reading.cutShort.length > 0 && (
        <Alert variant="warning">
          Results may be incomplete: searching inside words for{' '}
          {reading.cutShort.map((term) => `“${term}”`).join(', ')} was stopped early (too slow, or
          too many matches), so threads matching it may be missing. Use a whole word, or the start
          of one.
        </Alert>
      )}
      {reading.rankedWithin !== null && (
        <Alert variant="info">
          Many threads match. The best matches are shown first among the newest{' '}
          {reading.rankedWithin.toLocaleString()}; older matches follow, newest first. Add a word to
          narrow it.
        </Alert>
      )}
    </>
  );
};

/** The plain words for each row detail the time limit left unread (`search.detailsMissing`). */
const ROW_DETAIL_WORDS: Record<RowDetail, string> = {
  assignees: 'assignee',
  tickets: 'ticket',
  labels: 'labels',
  content: 'preview',
};

/** "a", "a and b", "a, b and c". */
const listed = (words: string[]) =>
  words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;

/**
 * The request time limit cut the answer: say so, and offer the same search without it. Row
 * details it left unread are named: the rows show them blank or neutral, and that blank is
 * unknown, not "none" (owner 2026-12-21). The full answer reads them all, so the line goes.
 *
 * The first sentence claims only what is true for every cut: the backend does not list what
 * else it dropped (threads, the count, the scope, snippets), and a details-only cut has all
 * rows and an exact count, so "threads or counts may be missing" would be wrong there.
 */
const IncompleteNotice = ({
  onLoadAll,
  detailsMissing,
}: {
  onLoadAll?: () => Promise<void> | void;
  detailsMissing: RowDetail[];
}) => (
  <Alert variant="warning" role="status" label="The result may be incomplete">
    <div className="flex flex-wrap gap-3 justify-between items-center">
      <span>
        This search stopped at its time limit, so the result may be incomplete.
        {detailsMissing.length > 0 &&
          ` Some details of the threads shown were not loaded: ${listed(
            detailsMissing.map((detail) => ROW_DETAIL_WORDS[detail])
          )}. Where they look empty, they are unknown.`}
      </span>
      <LoadAllButton onLoadAll={onLoadAll} />
    </div>
  </Alert>
);

/** "Load all results": the same search without the request time limit; busy while it reads. */
const LoadAllButton = ({ onLoadAll }: { onLoadAll?: () => Promise<void> | void }) => {
  const [loadingAll, setLoadingAll] = useState(false);
  if (!onLoadAll) return null;
  return (
    <Button
      size="sm"
      variant="outline"
      isLoading={loadingAll}
      disabled={loadingAll}
      onClick={() => {
        setLoadingAll(true);
        void Promise.resolve(onLoadAll()).finally(() => setLoadingAll(false));
      }}
    >
      Load all results
    </Button>
  );
};
