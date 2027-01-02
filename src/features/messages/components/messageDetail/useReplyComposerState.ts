import { useHipaaMode } from '@/hooks/useHipaaMode';
import { HIPAA_OFF_TEXT } from '@/lib/hipaa';
import { isHipaaBlockedType } from '@/components/shared/HipaaOffNote';
import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { messageService, type ReplyAssignIntent } from '@/services/message.service';
import type { Message } from '@/types';
import type { RichTextEditorHandle } from '@/components/shared/RichTextEditor';
import { resolveComposerWindow } from '../whatsappWindowState';
import { resolveReplyBlock } from '../replyBlockState';
import {
  resolveChatReplyBlock,
  resolveVisitorNoEmailBlock,
  type ChatAccountState,
} from '@/lib/visitorEmail';
import type { WhatsAppTemplate } from '../whatsappTemplates';
import type { KeptSendKey } from './sendKey';
import type { Setter } from './types';
import type { FailedSend, ResendTarget, StillSending } from '../deliveryState';
import {
  chosenChatAccount,
  NO_REPLY_FROM,
  normaliseReplyFrom,
  type ReplyFromOptions,
} from './replyFrom';

/** Files, send failures, the channel window, WhatsApp templates and the editor refs. */

export function useReplyComposerState(message: Message, composerMode: 'reply' | 'note') {
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [sendFailedError, setFailedReason] = useState<string | null>(null);
  // The reply event an ASYNC failure (`send-failed`) named: once the thread shows that reply as
  // delivered (a late answer from the channel), the bar would contradict the bubble, so it hides.
  // Any other change of the bar forgets it.
  const [sendFailedEventId, setSendFailedEventId] = useState<number | null>(null);
  // What is known about that reply from the send's 502 answer and the socket event together
  // (deliveryState.ts FailedSend): Retry, and the same text sent again, replace THAT reply.
  const failedSendRef = useRef<FailedSend | null>(null);
  // An undelivered reply put back in the composer by its Resend: the next reply replaces it.
  const [resendOf, setResendOf] = useState<ResendTarget | null>(null);
  // The reply the agent said "Not a resend" for: the same text sent then is a NEW reply, never a
  // resend of it — not even through "Send this reply again?" (useReplySend).
  const declinedResendRef = useRef<number | null>(null);
  // A failed send no `send-failed` event named (socket down, a proxy's 502): where to look for the
  // reply it made once the thread is read again (ownReplyAfter). Any other change of the bar
  // forgets it, as it does the named id.
  const [sendFailedAfter, setSendFailedAfter] = useState<{
    afterId: number;
    authorId: number;
  } | null>(null);
  // Set by a `send-failed` event alone (not this tab's own request): the bar is then shown only
  // when the reply it names is the current agent's (failedBarState) — the backend announces every
  // failure to the whole workspace, the stuck-send repair's too, and a colleague with the thread
  // open sent nothing. The bubble shows them the state.
  const [sendFailedOwnOnly, setSendFailedOwnOnly] = useState(false);
  // Is the bar up for this tab's OWN failed request? Then a `send-failed` event about another
  // reply (possibly a colleague's) leaves it alone (useLiveThreadSync).
  const ownFailureRef = useRef(false);
  // A reply request of this tab is out: its answer re-reads the thread, so a `send-failed` event
  // arriving meanwhile reads nothing (one failure = one re-read).
  const requestOutRef = useRef(false);
  /*
    A send of this composer is waiting for its thread or is out (reply, note or template): the ONE
    guard every way of sending reads — the button, Send ▾, the shortcut, the bar's Send again, a
    bubble's Resend. A ref, set and cleared synchronously: a second press in the same tick sees it.
  */
  const sendBusyRef = useRef(false);
  // Send was pressed with a reply that is on its way already: a notice, not a failure.
  const [stillSending, setStillSending] = useState<StillSending | null>(null);
  const setSendFailedError = useCallback<Setter<string | null>>((value) => {
    ownFailureRef.current = false;
    setSendFailedEventId(null);
    setSendFailedAfter(null);
    setSendFailedOwnOnly(false);
    setFailedReason(value);
  }, []);
  // This tab's own failed send: always its bar.
  const setSendFailedReason = useCallback((value: string | null) => {
    ownFailureRef.current = value !== null;
    setSendFailedOwnOnly(false);
    setFailedReason(value);
  }, []);
  // Retry is offered only for a failure a resend can fix, while the draft is still in the
  // composer (SendFailedBar). The async `send_failed` event never sets it: by then the composer
  // was cleared and there is nothing left to resend.
  const [sendFailureRetryable, setSendFailureRetryable] = useState(false);
  // The ownership answer the failed send carried, so Retry does not ask the agent again.
  const lastAssignRef = useRef<ReplyAssignIntent | undefined>(undefined);
  // …and the MODE it was sent in: after a switch to Internal note, "Retry" would otherwise post
  // the failed reply's text as a note — a different action under the same button.
  const lastSendModeRef = useRef<'reply' | 'note'>('reply');
  // Re-render each minute so a window that lapses while the thread is open disables the
  // composer on its own. Without this the agent keeps a stale "open" composer and writes
  // a reply that can no longer be delivered — the failure this feature exists to remove.
  const [windowTick, setWindowTick] = useState(0);
  // Approved-template send, reached only when the 24-hour window has closed. Templates are
  // fetched when the picker OPENS rather than with the conversation: most threads never
  // need them, and a request per opened conversation would buy nothing.
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [templates, setTemplates] = useState<WhatsAppTemplate[]>([]);
  const [templatesLoading, setTemplatesLoading] = useState(false);
  const [templateError, setTemplateError] = useState<string | null>(null);
  const richEditorRef = useRef<RichTextEditorHandle>(null);
  const noteEditorRef = useRef<RichTextEditorHandle>(null);
  // M06: idempotency token for the in-flight reply. Minted per logical send, REUSED on a
  // retry after failure (so the BE dedups a duplicate), cleared on success. Kept WITH the payload
  // it was minted for: only a resend of that same payload may reuse it — any other reply would get
  // the first one's accepted send back from the BE and never go out.
  const sendIdempotencyKeyRef = useRef<KeptSendKey | null>(null);
  // The same contract for a WhatsApp template send, kept apart: a template is a different send, so
  // it must neither carry a failed reply's token (the BE would answer with that reply and never send
  // the template) nor leave its own for the next reply.
  const templateIdempotencyKeyRef = useRef<KeptSendKey | null>(null);
  /*
    The From picker (reply from alias, 2026-12-02): the thread mailbox's own addresses, read once per
    thread — a chat channel has none, so it is not asked. Kept WITH the thread it was read for: a
    switch never shows the previous thread's addresses.
  */
  const [replyFromRead, setReplyFromRead] = useState<{ id: number; from: ReplyFromOptions } | null>(
    null
  );
  // …and a website chat with no email account: the same answer says which accounts its first
  // reply may go from (chatAccount), preset to the widget's.
  const chatNeedsAccount = message.channel === 'chat' && message.messageSourceId === null;
  const asksReplyFrom = !message.channel || message.channel === 'email' || chatNeedsAccount;
  useEffect(() => {
    if (!asksReplyFrom) return;
    let current = true;
    const id = message.id;
    messageService
      .getReplyFrom(id)
      .then((answer) => {
        if (current) setReplyFromRead({ id, from: normaliseReplyFrom(answer) });
      })
      .catch(() => {
        if (current) setReplyFromRead({ id, from: NO_REPLY_FROM });
      });
    return () => {
      current = false;
    };
  }, [message.id, asksReplyFrom]);
  const replyFrom =
    asksReplyFrom && replyFromRead?.id === message.id ? replyFromRead.from : NO_REPLY_FROM;
  // The agent's pick; null = follow the preset (MessageDetail). Forgotten when the thread or the
  // resend changes — a Resend set after the composer opened moves the picker to that reply's From.
  const choiceScope = `${message.id}|${resendOf?.eventId ?? ''}`;
  const [fromPick, setFromPick] = useState<{ scope: string; address: string } | null>(null);
  const fromChoice = fromPick?.scope === choiceScope ? fromPick.address : null;
  const setFromChoice = useCallback(
    (address: string) => setFromPick({ scope: choiceScope, address }),
    [choiceScope]
  );
  // The chat's account: the agent's pick for THIS thread, else the preset (chosenChatAccount).
  const [accountPick, setAccountPick] = useState<{ id: number; sourceId: number } | null>(null);
  const chatAccount = chatNeedsAccount ? (replyFrom.chatAccount ?? null) : null;
  const chatAccountId = chosenChatAccount(
    chatAccount,
    accountPick?.id === message.id ? accountPick.sourceId : null
  );
  const setChatAccountChoice = useCallback(
    (sourceId: number) => setAccountPick({ id: message.id, sourceId }),
    [message.id]
  );
  const chatAccountState: ChatAccountState = !chatNeedsAccount
    ? null
    : replyFromRead?.id !== message.id
      ? 'loading'
      : chatAccount === null
        ? null
        : { offered: chatAccount.sources.length, chosen: chatAccountId !== undefined };
  // The memo below reads the state; this names it by value (the object is rebuilt each render).
  const chatAccountKey =
    chatAccountState === null || chatAccountState === 'loading'
      ? chatAccountState
      : `${chatAccountState.offered}|${chatAccountState.chosen}`;

  useEffect(() => {
    if (!message.whatsappWindow) return;
    const timer = setInterval(() => setWindowTick((tick) => tick + 1), 60_000);
    return () => clearInterval(timer);
  }, [message.whatsappWindow]);

  // HIPAA mode: a reply on this channel would be refused. Notes stay, and so does what is typed.
  const hipaaMode = useHipaaMode();
  const channelOff = hipaaMode && isHipaaBlockedType(message.channel);

  const composerWindow = useMemo(
    () => {
      // A replyBlock (e.g. a Zendesk-imported Telegram thread) outranks the WhatsApp
      // window: channels never overlap, and the block is unconditional, not a countdown.
      if (channelOff) {
        const off = resolveReplyBlock({ reason: 'hipaa', message: HIPAA_OFF_TEXT }, composerMode);
        if (off.blocked) return off;
      }
      const block = resolveReplyBlock(message.replyBlock, composerMode);
      if (block.blocked) return block;
      // A website chat with no email account to reply from, or whose visitor left no email: read
      // from the thread's own record, so the block lifts by itself once a re-read brings the
      // address the visitor left.
      const noChatReply = resolveChatReplyBlock(message, composerMode, chatAccountState);
      return noChatReply.blocked
        ? noChatReply
        : resolveComposerWindow(message.whatsappWindow, composerMode);
    },
    // windowTick is a deliberate dependency: it is what makes the countdown advance and
    // the block engage when the window lapses with the view already open. ESLint calls it
    // "unnecessary" precisely BECAUSE the body does not reference it — the 60s tick is the
    // whole point, and removing it freezes the countdown on an open thread. Suppressed
    // rather than left as prose, so the next lint sweep cannot quietly "clean it up".
    // eslint-disable-next-line react-hooks/exhaustive-deps -- see above
    [
      message.whatsappWindow,
      channelOff,
      message.replyBlock,
      message.channel,
      message.sender,
      message.messageSourceId,
      composerMode,
      windowTick,
      chatAccountKey,
    ]
  );
  return {
    selectedFiles,
    setSelectedFiles,
    sendFailedError,
    setSendFailedError,
    sendFailedEventId,
    setSendFailedEventId,
    failedSendRef,
    ownFailureRef,
    requestOutRef,
    sendBusyRef,
    stillSending,
    setStillSending,
    sendFailedAfter,
    setSendFailedAfter,
    // The bar's reply: the one an event named, else where to look for it (ThreadSendFailedBar).
    failedBarReply: {
      eventId: sendFailedEventId,
      failedAfter: sendFailedAfter,
      ownOnly: sendFailedOwnOnly,
    },
    // The failed send's own reason, keeping the reply the `send-failed` event named (it may come
    // before the HTTP answer — review of #999, M4).
    setSendFailedReason,
    sendFailedOwnOnly,
    setSendFailedOwnOnly,
    resendOf,
    setResendOf,
    declinedResendRef,
    sendFailureRetryable,
    setSendFailureRetryable,
    lastAssignRef,
    lastSendModeRef,
    templatesOpen,
    setTemplatesOpen,
    templates,
    setTemplates,
    templatesLoading,
    setTemplatesLoading,
    templateError,
    setTemplateError,
    richEditorRef,
    noteEditorRef,
    sendIdempotencyKeyRef,
    templateIdempotencyKeyRef,
    replyFrom,
    fromChoice,
    setFromChoice,
    composerWindow,
    // No reply can be sent, whatever the composer's mode (useReplySend's guards).
    noChatReply: channelOff || resolveChatReplyBlock(message, 'reply', chatAccountState).blocked,
    // A chat with no email account: the picker's accounts, what it shows, the setter (null = none).
    chatAccountPicker:
      // Not when the visitor left no email: no account would reach them.
      chatAccount &&
      chatAccount.sources.length > 0 &&
      !resolveVisitorNoEmailBlock(message, 'reply').blocked
        ? {
            sources: chatAccount.sources,
            value: chatAccountId ?? null,
            onChange: setChatAccountChoice,
          }
        : null,
    // The account the reply names (`messageSourceId`); undefined = none (not such a chat, or none chosen).
    chatAccountId,
  };
}
