import type { DraftWithdrawnReason, Message } from '@/types';
import type { SuggestedAnswerMeta } from './messageDetailConstants';

/**
 * The thread's ONE prepared reply (thread signals 2026-12-22, design §3.4): the stored draft, and
 * only while it is live. The backend keeps a withdrawn draft on the message, marked
 * `suggestedAnswer.withdrawn`, so turning a rule or AI drafts back on can restore it; such a draft
 * is never offered. The served `draftWithdrawn` says the same; either one is enough. An older
 * backend writes neither and deletes instead, so its stored draft reads as before.
 */
export const isWithdrawnDraft = (
  message: Pick<Message, 'metadata' | 'draftWithdrawn'>
): boolean => {
  if (message.draftWithdrawn) return true;
  const stored = message.metadata?.suggestedAnswer as { withdrawn?: unknown } | null | undefined;
  return typeof stored?.withdrawn === 'object' && stored.withdrawn !== null;
};

/** The stored draft when it is live; `undefined` when there is none or it was withdrawn. */
export const liveStoredDraft = (
  message: Pick<Message, 'metadata' | 'draftWithdrawn'>
): SuggestedAnswerMeta | undefined =>
  isWithdrawnDraft(message)
    ? undefined
    : (message.metadata?.suggestedAnswer as SuggestedAnswerMeta | undefined);

/**
 * What the thread says in place of "No suggestion found" when the reply was withdrawn for a
 * reason a person can act on. An answered thread, or one whose customer wrote again, needs no
 * word on it: a new draft follows the new email, or nothing is owed.
 */
export const withdrawnReplyNote = (
  reason: DraftWithdrawnReason | null | undefined
): string | null => {
  switch (reason) {
    case 'rule_deleted':
      return 'The rule’s reply was withdrawn: the rule was deleted.';
    case 'rule_off':
      return 'The rule’s reply was withdrawn: the rule is off.';
    case 'drafts_off':
      return 'The AI reply was withdrawn: AI drafts are off.';
    default:
      return null;
  }
};
