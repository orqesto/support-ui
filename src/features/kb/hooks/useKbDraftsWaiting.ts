import { useEffect, useState } from 'react';
import { kbService } from '../services/kb.service';
import { logger } from '@/lib/logger';

/** The count that never answered: unknown, like a failed one. */
export const DRAFTS_COUNT_TIMEOUT_MS = 10_000;

/** `'unknown'`: the count failed or timed out — the page must not claim there are no drafts. */
export type KbDraftsWaiting = number | 'unknown' | null;

/**
 * How many entries are not live yet (`status: 'pending'`), for the Live answers list: an empty
 * live list with drafts waiting is not "still learning", and drafts behind the default filter must
 * be visible. `null` while unknown or when not asked (`enabled` false: a non-reviewer is capped to
 * live entries by the server, so the count would say nothing). A failed read, or one that does not
 * answer within DRAFTS_COUNT_TIMEOUT_MS, is `'unknown'`: never 0, which would bring back the false
 * "still learning". `reloadKey` re-reads it (each list read, so a decision updates it).
 */
export const useKbDraftsWaiting = (enabled: boolean, reloadKey: unknown): KbDraftsWaiting => {
  const [count, setCount] = useState<KbDraftsWaiting>(null);
  useEffect(() => {
    if (!enabled) {
      setCount(null);
      return;
    }
    let current = true;
    const timer = setTimeout(() => {
      if (current) setCount((known) => known ?? 'unknown');
    }, DRAFTS_COUNT_TIMEOUT_MS);
    kbService
      .getAll({ status: 'pending', page: 1, limit: 1 })
      .then((response) => {
        if (current) setCount(response?.data.pagination.total ?? 0);
      })
      .catch((error: unknown) => {
        logger.warn('Failed to count KB entries not live yet:', error);
        if (current) setCount('unknown');
      });
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [enabled, reloadKey]);
  return count;
};
