import { apiClient } from '@/lib/api-client';
import type { ApiResponse } from '@/types';

/**
 * Promoting an already-resolved conversation into the knowledge base.
 *
 * Its own module rather than two more methods on `message.service`: that file is at its
 * 650-code-line ceiling, and this is a distinct capability with its own two-step shape —
 * extract and show, then save what the agent kept.
 */

/** One Q&A a resolved thread could contribute, as returned by the candidates endpoint. */
export type KbQaCandidate = {
  question: string;
  answer: string;
  questionMessageId: number;
  answerMessageId: number;
  subject: string | null;
  questionFrom: string | null;
  answeredBy: string | null;
  /**
   * The personal-data check flagged this pair and Odly removed the personal data: `question` and
   * `answer` are Odly's copy (`subject` null). The agent checks it and saves. An older backend
   * never sends it.
   */
  odlyCleaned?: { removed: string[] };
  /** The pair holds personal data Odly could not remove: the reason, in words. */
  personalData?: string;
  /**
   * `personalData` says the text could not be CHECKED (the AI did not answer, or not within the
   * call's 40 s): the reason is shown as it is, not as personal data found. An older backend never
   * sends it.
   */
  personalDataNotChecked?: boolean;
};

/** What the agent kept, after any edits. The ids identify which extracted pair it came from. */
export type KbQaPairInput = {
  questionMessageId: number;
  answerMessageId: number;
  question: string;
  answer: string;
  /**
   * The entry's title as the agent edited it (the thread's subject can name the customer): the
   * backend checks this one instead of the thread's, and an empty one saves the default title. An
   * older backend drops the field: the agent's edited title is LOST there and the thread's subject
   * is checked and stored, so the backend change ships first.
   */
  subject?: string;
  /** The pair came as Odly's cleaned copy (also when the agent edited it): the entry is marked. */
  cleanedByOdly?: boolean;
};

export type KbPromoteOutcome = {
  approved: number;
  hidden: number;
  retired: number;
  pendingReview: number;
  rejected: number;
  /** Rows that are originals of a merged case (sent together with `partOfCase`; 0 when absent). */
  partOfCaseEntries: number;
  partOfCase: number[];
};

/** A pair the backend would not save: the reply reports an action done for one customer. */
export type KbPromoteRefusal = {
  questionMessageId: number;
  answerMessageId: number;
  /** The server's plain-words reason; show it as is. */
  reason: string;
};

export type KbPromoteResult = {
  ids: number[];
  outcome: KbPromoteOutcome;
  /** Pairs refused by the one-customer veto; [] when none (and on a backend that has no veto). */
  refused: KbPromoteRefusal[];
};

export const kbPromoteService = {
  /**
   * What this thread could contribute. Writes nothing; it runs the AI personal-data check and
   * Odly's cleaning of flagged pairs (within 40 s) — the agent confirms first. 409 when the conversation is not resolved or closed.
   */
  candidates: async (messageId: number): Promise<KbQaCandidate[]> => {
    const response = await apiClient.post<ApiResponse<{ candidates: KbQaCandidate[] }>>(
      `/api/messages/${messageId}/kb-candidates`,
      {}
    );
    return response.data.data?.candidates ?? [];
  },

  /**
   * Save the pairs the agent kept. Stored approved and attributed to them — returns the ids
   * actually CREATED, which is fewer than requested when a pair is already in the KB.
   */
  /**
   * What the saved entries ARE now, per the backend's `outcome` (kbPromoteController):
   * `approved` = actually served (approved, not hidden, not an original of a case); `hidden` = in
   * the KB but hidden — only a KB reviewer can restore it; `retired` = its source was removed (kept
   * for the record, never used); `pendingReview` = waiting on a reviewer;
   * `rejected` = a reviewer rejected it; `partOfCase` = ids of merged cases this pair is an
   * original of. The deployed backend sends no `hidden` / `retired` / `partOfCase` (read as none), and an
   * older one no `outcome` at all (derived from `pendingReview`, as before).
   */
  promote: async (messageId: number, pairs: KbQaPairInput[]): Promise<KbPromoteResult> => {
    const response = await apiClient.post<
      ApiResponse<{
        knowledgeBaseIds: number[];
        pendingReview?: boolean;
        outcome?: Partial<KbPromoteOutcome>;
        refused?: KbPromoteRefusal[];
      }>
    >(`/api/messages/${messageId}/kb-entries`, { pairs });
    const data = response.data.data;
    const ids = data?.knowledgeBaseIds ?? [];
    const outcome = data?.outcome;
    const refused = Array.isArray(data?.refused) ? data.refused : [];
    if (!outcome) {
      const waiting = data?.pendingReview === true;
      return {
        ids,
        refused,
        outcome: {
          approved: waiting ? 0 : ids.length,
          hidden: 0,
          retired: 0,
          pendingReview: waiting ? ids.length : 0,
          rejected: 0,
          partOfCaseEntries: 0,
          partOfCase: [],
        },
      };
    }
    return {
      ids,
      refused,
      outcome: {
        approved: outcome.approved ?? 0,
        hidden: outcome.hidden ?? 0,
        retired: outcome.retired ?? 0,
        pendingReview: outcome.pendingReview ?? 0,
        rejected: outcome.rejected ?? 0,
        partOfCaseEntries: outcome.partOfCaseEntries ?? 0,
        partOfCase: Array.isArray(outcome.partOfCase) ? outcome.partOfCase : [],
      },
    };
  },
};
