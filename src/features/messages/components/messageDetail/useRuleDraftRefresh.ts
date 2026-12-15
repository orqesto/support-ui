import { useState } from 'react';
import { messageService } from '@/services/message.service';
import { logger } from '@/lib/logger';

/**
 * Re-write a keyword rule's kept draft from the rule as it is NOW (BE `refresh-rule-draft`,
 * ruleDraftRefresh.ts). The rewrite is stored server-side and announced (`conversation:updated`),
 * which re-reads the open thread — this hook only reports the call's own state. A rule that is
 * gone or off answers `refreshed: false`; the next read drops the draft on its own.
 */
export const useRuleDraftRefresh = (conversationId: number) => {
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);
  const refresh = async () => {
    setRefreshing(true);
    setFailed(false);
    try {
      const result = await messageService.refreshRuleDraft(conversationId);
      if (result?.data?.refreshed !== true) setFailed(true);
    } catch (error) {
      logger.warn('Keyword rule draft refresh failed', { error });
      setFailed(true);
    } finally {
      setRefreshing(false);
    }
  };
  return { refreshing, failed, refresh };
};
