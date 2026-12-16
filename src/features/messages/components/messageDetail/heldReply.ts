import type { ReplyAssignIntent } from '@/services/message.service';
import type { RecipientDraft } from '../RecipientFields';
import type { useComposerText } from './useComposerText';
import type { AfterSend } from './useSendActions';

/** The reply as it was when Send was pressed: what a send that waits for the thread sends. */
export type HeldReply = {
  composer: string;
  composerMode: 'reply' | 'note';
  selectedFiles: File[];
  recipientDraft: RecipientDraft;
  aiSource: ReturnType<typeof useComposerText>['aiSource'];
  aiDraft: ReturnType<typeof useComposerText>['aiDraft'];
  /** What happens after it is out (resolve, save to KB, hold, nothing) — as pressed, too. */
  after: AfterSend;
  /** The From the picker showed when Send was pressed (null: no picker). */
  from: string | null;
  /** A chat with no email account: the account chosen when Send was pressed (undefined: none). */
  chatAccountId?: number;
};

/** A reply waiting for its thread's events (useReplySend's `waitingRef`). */
export type WaitingReply = {
  readUnderWay: boolean;
  messageId: number;
  args: [ReplyAssignIntent | undefined, boolean, boolean, boolean];
  held: HeldReply;
  timer: ReturnType<typeof setTimeout>;
};
