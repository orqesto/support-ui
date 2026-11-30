import type { MessageEvent } from '@/types';
import { allowedByWords } from './autoReplyReasons';

export type AutoSentMark = { label: string; title: string };

const TITLE = 'Nobody on the team wrote or sent this reply: it went out on its own.';

/**
 * The mailbox's automatic receipt confirmation ("we got your message"): the backend writes it as a
 * `bot_reply` with `metadata.acknowledgmentReply` (and `source: 'acknowledgment'`). It answers
 * nothing — the customer's email is still waiting for a reply.
 */
export const isReceiptConfirmation = (msg: Pick<MessageEvent, 'type' | 'metadata'>): boolean =>
  msg.type !== 'inbound' &&
  (msg.metadata?.acknowledgmentReply === true || msg.metadata?.source === 'acknowledgment');

/**
 * The mark on a reply that went out with no person behind it, read from the event itself:
 * - the receipt confirmation ("we got your message"): `metadata.acknowledgmentReply` (it carries
 *   no `isAutoReply`);
 * - a keyword rule's reply: `source: 'keyword_rule'` / `keywordRule.name`;
 * - the AI's reply: `repliedByAI` — except on mail the backend's own email service recorded
 *   (`source: 'email_service'`), which stamps it on templated mail no model wrote;
 * - anything else a bot sent (`type: 'bot_reply'`, or `isAutoReply`): the plain mark.
 * Null: a person's reply, or a customer's message.
 */
export const autoSentMark = (msg: Pick<MessageEvent, 'type' | 'metadata'>): AutoSentMark | null => {
  if (msg.type === 'inbound') return null;
  const meta = msg.metadata ?? {};
  // Why it was allowed to go, when the event says (`allowedBy`, backend 2026-11-23).
  const rule = meta.keywordRule as { name?: unknown } | null | undefined;
  const ruleName = typeof rule?.name === 'string' && rule.name ? rule.name : null;
  const byRule = ruleName !== null || meta.source === 'keyword_rule';
  const receipt = isReceiptConfirmation(msg);
  // A rule's and a receipt confirmation's fixed text is the team's own; a bot's is just fixed.
  const allowed = allowedByWords(meta.allowedBy, byRule || receipt);
  const why = allowed ? ` Allowed because ${allowed}.` : '';
  if (receipt) {
    return {
      label: 'Sent automatically · receipt confirmation',
      title: `${TITLE} The mailbox's receipt confirmation.${why}`,
    };
  }
  if (meta.isAutoReply !== true && msg.type !== 'bot_reply') return null;
  if (byRule) {
    return {
      label: 'Sent automatically · keyword rule',
      title: `${TITLE} ${ruleName ? `Keyword rule "${ruleName}"` : 'A keyword rule'}.${why}`,
    };
  }
  if (meta.repliedByAI === true && meta.source !== 'email_service') {
    return { label: 'Sent automatically · AI-written', title: `${TITLE} Written by the AI.${why}` };
  }
  return { label: 'Sent automatically', title: `${TITLE}${why}` };
};
