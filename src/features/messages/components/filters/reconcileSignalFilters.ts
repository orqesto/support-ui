import { servesThreadSignals, type FilterSignals } from '../aiStateOptions';
import type { FilterState } from '@/features/messages/stores/messagesStore';
import { normalizeAiStateCsv } from '@/features/messages/hooks/useMessagesUrlSync';

/**
 * The filters set before the workspace's signals were known (a link, a saved view, the stored
 * filters), made to fit them once they are: each filter then has its token, and nothing is sent
 * that no token shows.
 *
 * - A backend that does not serve the thread signals (`servesThreadSignals`): the AI State keeps
 *   the one value its list knows, Made by goes; the KB, merged and also-matched filters, which a
 *   backend without `signals` does not know, go too.
 * - A backend that serves them: the AI State keeps the served values (an old one rewritten),
 *   Made by stays (where the workspace has no keyword replies, the bar still offers it while it
 *   is set: an old keyword link lists nothing, honestly, instead of every AI reply), and each
 *   signal filter only where its signal is on.
 *
 * Returns only what changes; `null` when everything already fits. A failed read is every signal
 * on (getFilterSignals), so it changes nothing that a newer backend knows.
 */
export const reconcileSignalFilters = (
  filters: FilterState,
  signals: FilterSignals | null
): Partial<FilterState> | null => {
  const patch: Partial<FilterState> = {};
  const served = servesThreadSignals(signals);
  const aiState = filters.aiState ?? 'all';
  const nextAiState = normalizeAiStateCsv(aiState, served) ?? 'all';
  if (nextAiState !== aiState) patch.aiState = nextAiState;

  if (filters.madeBy && filters.madeBy !== 'all' && !served) patch.madeBy = 'all';

  if (filters.kbOutcome && filters.kbOutcome !== 'all' && !signals?.kbOutcome) {
    patch.kbOutcome = 'all';
  }
  if (filters.hasMergedThreads && !signals?.mergedThreads) patch.hasMergedThreads = false;
  if (filters.alsoMatchedTeam && !signals?.alsoMatched) patch.alsoMatchedTeam = false;

  return Object.keys(patch).length > 0 ? patch : null;
};
