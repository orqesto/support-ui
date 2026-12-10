import { apiClient } from '@/lib/api-client';
import type { ApiResponse } from '@/types';

/**
 * The bot's own fixed texts (Settings → AI → Bot texts): what the chat says when it declines an
 * off-topic question, offers a hand-over, has no answer, or is not sure. One text per key and
 * language; a workspace text replaces the built-in one.
 */
export type BotTextKey =
  | 'out_of_scope_decline'
  | 'escalation_offer'
  | 'no_answer'
  | 'low_confidence';

export type BotTextSource = 'workspace' | 'built_in';

export type BotText = {
  key: BotTextKey;
  language: string;
  text: string;
  source: BotTextSource;
};

export type BotTextsData = {
  /** Any enabled workspace-wide hand-over offer: the offer after an answer is On. */
  offerEnabled: boolean;
  /**
   * The fixed out-of-scope decline is switched on for this workspace. While false the decline
   * text is kept, but out-of-scope chats still get a written reply.
   */
  declineInUse: boolean;
  texts: BotText[];
};

/** The longest text the backend accepts (1,000 is allowed). */
export const BOT_TEXT_MAX_LENGTH = 1000;

const BASE = '/api/bot-texts';

export const botTextsService = {
  get: async (): Promise<BotTextsData> => {
    const response = await apiClient.get<ApiResponse<Partial<BotTextsData>>>(BASE);
    const data = response.data.data;
    return {
      offerEnabled: data?.offerEnabled === true,
      declineInUse: data?.declineInUse === true,
      texts: Array.isArray(data?.texts) ? data.texts : [],
    };
  },

  /** Returns the source the backend gives the saved text (an offer saved as the built-in text is built_in). */
  save: async (key: BotTextKey, language: string, text: string): Promise<BotTextSource> => {
    const response = await apiClient.put<ApiResponse<{ source?: BotTextSource }>>(
      `${BASE}/${key}/${language}`,
      { text }
    );
    return response.data.data?.source === 'built_in' ? 'built_in' : 'workspace';
  },

  /** Back to the built-in text for this language. */
  reset: async (key: BotTextKey, language: string): Promise<void> => {
    await apiClient.delete(`${BASE}/${key}/${language}`);
  },

  /** Workspace-wide: the hand-over offer after an answer. */
  setOfferEnabled: async (enabled: boolean): Promise<void> => {
    await apiClient.put(`${BASE}/escalation_offer/enabled`, { enabled });
  },
};
