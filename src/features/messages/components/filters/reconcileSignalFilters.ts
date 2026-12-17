import type { FilterSignals } from '../aiStateOptions';
import type { FilterState } from '@/features/messages/stores/messagesStore';
import { normalizeAiStateCsv } from '@/features/messages/hooks/useMessagesUrlSync';

/**
 * The filters set before the workspace's signals were known (a link, a saved view, the stored
 * filters), made to fit them once they are: each filter then has its token, and nothing is sent
 * that no token shows.
 *
 * - Older backend (`null`): the AI State keeps the one value its list knows; the KB, merged and
 *   also-matched filters, which it does not know, go.
 * - Newer backend: the AI State keeps the values it knows (a stored `needs_review` opens the
 *   review family), "Keyword auto-reply" only where the workspace has the mark, and each signal
 *   filter only where its signal is on.
 *
 * Returns only what changes; `null` when everything already fits. A failed read is every signal
 * on (getFilterSignals), so it changes nothing that a newer backend knows.
 */
export const reconcileSignalFilters = (
  filters: FilterState,
  signals: FilterSignals | null
): Partial<FilterState> | null => {
  const patch: Partial<FilterState> = {};
  const aiState = filters.aiState ?? 'all';
  const read = normalizeAiStateCsv(aiState, signals !== null);
  const kept =
    read && signals && !signals.keywordReply
      ? read
          .split(',')
          .filter((value) => value !== 'keyword_reply')
          .join(',')
      : read;
  const nextAiState = kept === undefined || kept === '' ? 'all' : kept;
  if (nextAiState !== aiState) patch.aiState = nextAiState;

  if (filters.kbOutcome && filters.kbOutcome !== 'all' && !signals?.kbOutcome) {
    patch.kbOutcome = 'all';
  }
  if (filters.hasMergedThreads && !signals?.mergedThreads) patch.hasMergedThreads = false;
  if (filters.alsoMatchedTeam && !signals?.alsoMatched) patch.alsoMatchedTeam = false;

  return Object.keys(patch).length > 0 ? patch : null;
};
