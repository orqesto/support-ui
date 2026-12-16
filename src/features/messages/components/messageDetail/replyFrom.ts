import type { MessageEvent } from '@/types';
import type { ChatReplyAccount } from '@/services/message.service';
import type { ResendTarget } from '../deliveryState';

/**
 * The reply composer's From (owner 2026-12-02): the thread mailbox's own addresses, main first,
 * and the one a reply goes from by default (GET /api/messages/:id/reply-from).
 *
 * `options: []` — a chat channel, a thread whose mailbox cannot be read, a backend without the
 * route: no picker, and no `fromAddress` is ever sent (the server refuses one there).
 */
export type ReplyFromOptions = {
  options: string[];
  defaultFrom: string | null;
  /** A website chat with no email account: the accounts its first reply may go from (else null). */
  chatAccount?: ChatReplyAccount | null;
};

export const NO_REPLY_FROM: ReplyFromOptions = {
  options: [],
  defaultFrom: null,
  chatAccount: null,
};

/**
 * The account a chat's first reply goes from: the agent's pick while it is still offered, else the
 * widget's account (the preset), else none — Send then waits for a pick. No choice ⇒ undefined.
 */
export const chosenChatAccount = (
  chatAccount: ChatReplyAccount | null | undefined,
  pick: number | null
): number | undefined => {
  if (!chatAccount) return undefined;
  if (pick !== null && chatAccount.sources.some((source) => source.id === pick)) return pick;
  return chatAccount.suggestedSourceId ?? undefined;
};

/** The service's one cleaning, re-read here too: a mocked or older answer may be anything. */
export { normaliseReplyFrom } from '@/services/message/messageCompose.api';

const same = (left: string, right: string) => left.toLowerCase() === right.toLowerCase();

/** The option spelling of `address`, when it is one of the mailbox's addresses. */
const optionOf = (options: string[], address: string | null | undefined): string | null =>
  address ? (options.find((option) => same(option, address)) ?? null) : null;

/**
 * What the picker shows until the agent picks: the server's default — or, while the composer
 * resends an undelivered reply, the From that reply went from (still one of the mailbox's
 * addresses; its event not loaded ⇒ the default). Retry and "Send this reply again?" do not move
 * it: the picker keeps what it shows.
 */
export const replyFromPreset = (
  { options, defaultFrom }: ReplyFromOptions,
  resendOf: ResendTarget | null,
  threadMessages: Pick<MessageEvent, 'id' | 'authorEmail'>[]
): string | null => {
  const fallback = optionOf(options, defaultFrom) ?? options[0] ?? null;
  if (resendOf === null) return fallback;
  const replaced = threadMessages.find((event) => event.id === resendOf.eventId);
  return optionOf(options, replaced?.authorEmail) ?? fallback;
};

/**
 * The `fromAddress` a reply carries. A resend (or Retry) always names the From the picker shows —
 * the server would otherwise take the replaced reply's own. A new reply names it only when the
 * agent moved it off the default. No options ⇒ never.
 */
export const replyFromToSend = (
  { options, defaultFrom }: ReplyFromOptions,
  shown: string | null,
  resending: boolean
): string | undefined => {
  const chosen = optionOf(options, shown);
  if (chosen === null) return undefined;
  if (resending) return chosen;
  // No default named: the server goes from the main address (the first) — that is the default.
  return same(chosen, defaultFrom ?? options[0]) ? undefined : chosen;
};

/** What the picker shows: the agent's pick, else the preset (see above). */
export const shownReplyFrom = (
  replyFrom: ReplyFromOptions,
  fromChoice: string | null,
  resendOf: ResendTarget | null,
  threadMessages: Pick<MessageEvent, 'id' | 'authorEmail'>[]
): string | null => fromChoice ?? replyFromPreset(replyFrom, resendOf, threadMessages);

/** The composer's picker: the addresses, what it shows (the pick, else the preset), the setter. */
export const composerReplyFrom = (
  state: {
    replyFrom: ReplyFromOptions;
    fromChoice: string | null;
    setFromChoice: (address: string) => void;
    resendOf: ResendTarget | null;
  },
  threadMessages: Pick<MessageEvent, 'id' | 'authorEmail'>[]
) => ({
  options: state.replyFrom.options,
  value: shownReplyFrom(state.replyFrom, state.fromChoice, state.resendOf, threadMessages),
  onChange: state.setFromChoice,
});
