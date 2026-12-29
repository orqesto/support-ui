import type React from 'react';
import { useEffect, useId, useRef, useState } from 'react';
import { Paperclip, BookOpen } from 'lucide-react';
import { useAuthStore } from '@/stores/authStore';
import { Button } from '@/components/ui/Button';
import { Tooltip } from '@/components/ui/Tooltip';
import { ResizeHandle } from '@/components/ui/ResizeHandle';
import { useComposerHeight } from './useComposerHeight';
import RichTextEditor from '@/components/shared/LazyRichTextEditor';
import { extractImageFiles } from '@/components/shared/extractImageFiles';
import { ComposerAiActions } from './ComposerAiActions';
import { isBlankRichText } from '@/lib/stripHtml';
import { TemplatePicker } from '@/components/shared/TemplatePicker';
import { RecipientFields, replyToLabel } from './RecipientFields';
import { ReplyFromPicker } from './messageDetail/ReplyFromPicker';
import { ChatAccountPicker } from './messageDetail/ChatAccountPicker';
import { useIsPhone } from './useIsPhone';
import { TranslateButton } from '@/components/shared/TranslateButton';
import { RestoredDraftNotice } from '@/components/shared/RestoredDraftNotice';
import { useAiConfigured } from '@/hooks/useAiConfigured';
import { useAiDraftsOff } from '@/features/settings/shell';
import { ComposerSendButton } from './ComposerSendButton';
import { SignatureReviewNotice } from './SignatureReviewNotice';
import { useOpenOnNewAddress } from './useOpenOnNewAddress';
import type { MessageComposerProps } from './composer/types';
import { AssignedNote, showAssignedNote } from '../presence/AssignedNote';
import {
  AI_AT_REST,
  IBTN,
  isTextEntry,
  PHONE_TOOLS,
  TOOL_DIVIDER,
} from './composer/composerConstants';
import { useOutsidePressFold } from './composer/useOutsidePressFold';
import { useComposerTemplates } from './composer/useComposerTemplates';
import {
  ComposerFileChips,
  ComposerModeTabs,
  ComposerPlainSend,
  ComposerSignature,
  ComposerWindowNotice,
} from './composer/ComposerParts';

export type { MessageComposerProps } from './composer/types';

// ─── Component ────────────────────────────────────────────────────────────────

export function MessageComposer({
  message,
  composer,
  setComposer,
  composerMode,
  setComposerMode,
  recipientDraft,
  onRecipientDraftChange,
  participants,
  submitting,
  replyFrom,
  chatAccount,
  onSend,
  richEditorRef,
  noteEditorRef,
  onOpenSimilarMessages,
  selectedFiles,
  onFilesChange,
  sendBlockedReason = null,
  windowRemaining = null,
  windowTone = 'none',
  onUseTemplate = null,
  onAiSourceChange,
  shortcutHint,
  decisions,
  hidden = false,
  sendActions,
  sendAction = 'send',
  onSendWith,
  onSendPick,
  onOpenChange,
  restoredDraft = false,
  restoredFiles = 0,
  onDiscardRestoredDraft,
}: MessageComposerProps) {
  const user = useAuthStore((store) => store.user);
  const [isDragging, setIsDragging] = useState(false);

  /*
    v4 mobile (M7), every screen size since 2026-10-29 (an open empty box took over half a laptop
    window from the conversation): at rest the composer is one 24px-radius pill — a one-line input, AI draft
    and a round Send. Pressing into it, focusing it or typing opens the full editor; an outside
    press closes it again, but only while there is nothing in it (no text, file or address) — a
    draft is never folded away. Opened on CLICK rather than pointerdown: the open composer is
    taller, and growing between press and release moved the control out from under the finger, so
    the click landed on whatever slid beneath it.
  */
  const isPhone = useIsPhone();
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  // Bumped on each close so the editor remounts in its collapsed one-line form.
  const [restGeneration, setRestGeneration] = useState(0);
  const draftEmpty =
    isBlankRichText(composer) &&
    selectedFiles.length === 0 &&
    !recipientDraft?.to.trim() &&
    !recipientDraft?.cc.trim() &&
    !recipientDraft?.bcc.trim();
  const atRest = !open;
  // A folded DRAFT hides its files and Cc/Bcc: the folded round Send opens the box to show them.
  const openForReview = () => {
    const editorRef = composerMode === 'note' ? noteEditorRef : richEditorRef;
    setOpen(true);
    setTimeout(() => editorRef.current?.focus('end'), 0);
  };
  useEffect(() => {
    onOpenChange?.(!atRest);
  }, [atRest, onOpenChange]);
  // Text that came back from this browser is shown open, never folded into the one-line pill.
  useEffect(() => {
    if (restoredDraft) setOpen(true);
  }, [restoredDraft]);
  // Says what AI draft does with what is typed — before, only the button's hover title did, and a
  // phone has no hover. Only where the button is offered (the same conditions ComposerAiActions
  // uses), and not in the one-line pill at rest on a phone, where it would be cut off.
  const { aiConfigured } = useAiConfigured();
  const { off: aiDraftsOff } = useAiDraftsOff();
  const replyAs = `Reply as ${user?.firstName ?? 'you'}…`;
  const replyPlaceholder =
    aiConfigured && !aiDraftsOff && !atRest
      ? // One line in the slide-over's 44px editor: the longer hint wrapped and its second line was
        // cut off. "Empty = from the knowledge base" is on the AI draft button's own hover.
        `${replyAs} or type the facts and press AI draft.`
      : replyAs;
  const openComposer = () => {
    if (!open) setOpen(true);
  };
  /*
    Fold on purpose — a draft included (owner, 2026-11-03): the editor toolbar's Collapse. An
    outside press never folds a draft away (it may be an accident), so with text in the box there
    was no way back to the thread's full header, which shrinks while the box is open — and that
    Collapse only hid the editor's text behind its hint, leaving the box open. The text stays: the
    pill shows its first line, and pressing into the pill opens the box with it. Not while an AI
    draft is being written.
  */
  /*
    The Collapse press BEGAN inside the box, so the document listener below reads it as a press
    into the composer and opens it again — the box folded and reopened within one click (staging,
    2026-11-03). Set by the fold, consumed by that same click.
  */
  const foldedByThisClickRef = useRef(false);
  const foldComposer = () => {
    if (!open || aiActiveRef.current) return;
    foldedByThisClickRef.current = true;
    // Only THIS click: cleared once it has been dispatched, so a fold that came without one can
    // never swallow the next press (the one that opens the box again).
    window.setTimeout(() => {
      foldedByThisClickRef.current = false;
    }, 0);
    setOpen(false);
    setRestGeneration((gen) => gen + 1);
  };
  // Text or an address arriving from elsewhere (a KB answer, "Reply to this message") opens it.
  useEffect(() => {
    if (!draftEmpty) setOpen(true);
  }, [draftEmpty]);
  useOpenOnNewAddress(recipientDraft, () => setOpen(true));
  const draftEmptyRef = useRef(draftEmpty);
  draftEmptyRef.current = draftEmpty;
  const openRef = useRef(open);
  openRef.current = open;
  /*
    An AI draft is being written: the editor is locked (the draft is about to replace its content)
    and the phone composer never folds away mid-request. The ref feeds the document listener.
  */
  const [aiBusy, setAiBusy] = useState(false);
  /*
    A new draft session for the template hook each time a send starts (review 1.1.330 F1): a
    template's files that land after the reply went are not attached to the thread's NEXT reply.
    Adjusted during render (React's "store info from previous renders"), not in an effect.
  */
  const [sendGeneration, setSendGeneration] = useState(0);
  const [wasSubmitting, setWasSubmitting] = useState(submitting);
  if (submitting !== wasSubmitting) {
    setWasSubmitting(submitting);
    if (submitting) setSendGeneration((prev) => prev + 1);
  }
  const { templateError, insertTemplate, attachingTemplateFiles } = useComposerTemplates({
    sessionKey: `${message.id}:${sendGeneration}`,
    selectedFiles,
    setComposer,
    richEditorRef,
    onFilesChange,
  });
  // One gate for both Send buttons. Text is required even with files attached (no
  // attachment-only sends); the channel block outranks the blank-text hint — if the window is
  // shut, filling the box in changes nothing and saying so would mislead.
  const sendDisabled =
    isBlankRichText(composer) ||
    submitting ||
    aiBusy ||
    attachingTemplateFiles ||
    Boolean(sendBlockedReason);
  // The notice above the box, when it shows: what the blocked Send controls are described by.
  const noticeId = useId();
  const blockDescribedBy = sendBlockedReason && windowTone !== 'info' ? noticeId : undefined;
  const sendTitle =
    sendBlockedReason ??
    (attachingTemplateFiles ? 'Attaching template files…' : undefined) ??
    (isBlankRichText(composer) ? 'Add a message — attachments alone can’t be sent' : undefined);
  // An open tool's name on hover — the design-system tooltip, not the browser's title (repo rule);
  // none on the folded pill, where the tools are hidden.
  const withTip = (content: string, node: React.ReactNode) =>
    atRest ? (
      node
    ) : (
      <Tooltip content={content} size="sm">
        {node}
      </Tooltip>
    );
  const aiActiveRef = useRef(false);
  useOutsidePressFold({
    rootRef,
    foldedByThisClickRef,
    openRef,
    draftEmptyRef,
    aiActiveRef,
    setOpen,
    setRestGeneration,
  });
  /*
    Focus opens it only when it lands where text is typed. Chrome Android focuses a button on
    the PRESS, so opening on any focus grew the composer between press and release and the tap
    landed on whatever slid under the finger (the AI draft button missed its first tap). Buttons
    open it through the click path above instead.
  */
  const onComposerFocus = (event: React.FocusEvent<HTMLDivElement>) => {
    if (isTextEntry(event.target)) openComposer();
  };
  // The editor's height on a phone: 96px (a note 134px) open, the desktop 44px otherwise.
  const editorMinHeight = isPhone ? (composerMode === 'note' ? '134px' : '96px') : '44px';
  // The editor's height, dragged on the box's top edge (useComposerHeight).
  const sizing = useComposerHeight({
    rootRef,
    composerMode,
    isPhone,
    atRest,
    remountKey: restGeneration,
    defaultMinHeight: editorMinHeight,
  });
  // The collapsed editor as the pill's one-line input.
  const restEditorClass = atRest
    ? 'flex-1 min-w-0 h-10 sm:h-8 py-0 px-3 text-base sm:text-sm rounded-full'
    : '';

  const handleFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    if (event.target.files) onFilesChange([...selectedFiles, ...Array.from(event.target.files)]);
    // Reset so selecting the SAME file again still fires onChange.
    event.target.value = '';
  };

  const handleRemoveFile = (index: number) => {
    if (submitting) return;
    onFilesChange(selectedFiles.filter((_, idx) => idx !== index));
  };

  // Append image files pasted (Ctrl+V) or dropped into the composer.
  const addImageFiles = (files: File[]) => {
    if (submitting) return;
    if (files.length) onFilesChange([...selectedFiles, ...files]);
  };

  return (
    <div
      ref={rootRef}
      data-testid="message-composer"
      data-state={atRest ? 'rest' : 'open'}
      data-phone-state={isPhone ? (atRest ? 'rest' : 'open') : undefined}
      onFocus={onComposerFocus}
      onInput={openComposer}
      // v4 mobile: sticky to the bottom of the screen with a top shadow, clear of the home bar.
      className={`flex-shrink-0 px-3.5 pt-[9px] pb-[11px] border-t border-border bg-card max-sm:sticky max-sm:bottom-0 max-sm:z-[6] max-sm:px-2.5 max-sm:pt-2 max-sm:pb-[calc(10px+env(safe-area-inset-bottom))] max-sm:shadow-[0_-8px_20px_-14px_rgb(0_0_0/0.35)] ${hidden ? 'hidden' : ''}`}
      onDragOver={(event) => {
        if (submitting) return;
        event.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={(event) => {
        // Ignore leaves into child elements; only clear when leaving the composer.
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
        setIsDragging(false);
      }}
      onDrop={(event) => {
        setIsDragging(false);
        // Always prevent the browser from opening/navigating to a dropped file.
        event.preventDefault();
        if (submitting) return;
        // Drops that land on the editor are handled by the editor's own drop
        // handler — skip here so the image isn't attached twice (the native drop
        // event bubbles up to this container too).
        const target = event.target as HTMLElement | null;
        if (target?.closest?.('[contenteditable="true"]')) return;
        const images = extractImageFiles(event.dataTransfer);
        if (images.length) addImageFiles(images);
      }}
    >
      {/* Drag to make the reply / note editor taller or shorter; double-click (or Home) for the
          default. Open box on a desktop only: the folded one-line box has nothing to size. */}
      {sizing.handle && <ResizeHandle {...sizing.handle} className="-mt-[7px] mb-1" />}
      {/* v3: the two things this box can do, as tabs — the mode used to be reachable only from
          the Notes tab or the N key, so nothing on screen said a note was an option here. The
          key hint sits on the right, built from the same context the shortcuts read. */}
      <ComposerModeTabs
        atRest={atRest}
        composerMode={composerMode}
        setComposerMode={setComposerMode}
        noteEditorRef={noteEditorRef}
        richEditorRef={richEditorRef}
        shortcutHint={shortcutHint}
      />

      {/* Decision 6: a reply is being written on a thread someone else owns — say whose (it
          blocks nothing). */}
      {showAssignedNote({
        assigneeId: message.assigneeId,
        myId: user?.id,
        composer,
        mode: composerMode,
      }) && (
        <AssignedNote
          assigneeId={message.assigneeId as number}
          fallbackName={message.assigneeName}
        />
      )}

      {/* WhatsApp 24-hour window. Shown ABOVE the input so the agent reads it before
          typing, not after pressing send. Only rendered when there is something to say —
          a permanent banner would train people to ignore this space. */}
      {restoredDraft && onDiscardRestoredDraft && (
        <RestoredDraftNotice
          onDiscard={onDiscardRestoredDraft}
          fileCount={restoredFiles}
          label={
            composerMode === 'note'
              ? 'Restored your unsent internal note'
              : 'Restored your unsent reply'
          }
        />
      )}

      {(sendBlockedReason || windowRemaining) && windowTone !== 'info' && (
        <ComposerWindowNotice
          id={noticeId}
          windowTone={windowTone}
          sendBlockedReason={sendBlockedReason}
          windowRemaining={windowRemaining}
          onUseTemplate={onUseTemplate}
        />
      )}

      {/* Input frame — `relative` anchors the AI panel, which opens upward. */}
      <div
        data-testid="composer-field"
        className={`relative rounded-[10px] border transition-[border-color,box-shadow] ${
          atRest ? 'flex items-center gap-1 p-1 !rounded-[24px]' : ''
        } ${
          isDragging
            ? 'border-primary border-dashed ring-2 ring-primary/30'
            : composerMode === 'note'
              ? 'border-note-line border-l-[3px] border-l-note bg-note-muted'
              : 'border-border bg-raised focus-within:border-primary focus-within:ring-[3px] focus-within:ring-primary-muted'
        }`}
      >
        {/* Addressing, above the editor as in any mail client. Reply-only: an
            internal note is not delivered to anyone. */}
        {composerMode === 'reply' && replyFrom && !atRest && (
          <ReplyFromPicker
            options={replyFrom.options}
            value={replyFrom.value}
            onChange={replyFrom.onChange}
            disabled={submitting}
          />
        )}
        {composerMode === 'reply' && chatAccount && !atRest && (
          <ChatAccountPicker
            sources={chatAccount.sources}
            value={chatAccount.value}
            onChange={chatAccount.onChange}
            disabled={submitting}
          />
        )}
        {composerMode === 'reply' && recipientDraft && onRecipientDraftChange && !atRest && (
          <RecipientFields
            draft={recipientDraft}
            onChange={onRecipientDraftChange}
            defaultTo={replyToLabel(message)}
            participants={participants}
            disabled={submitting}
          />
        )}
        {composerMode === 'reply' ? (
          <RichTextEditor
            // Keyed by mode: both branches are the same component in the same slot, so without
            // a key React REUSES the instance and TipTap keeps the first placeholder — a note
            // said "Reply as …", which is exactly the confusion the placeholder exists to stop.
            key={`reply-${restGeneration}`}
            ref={richEditorRef}
            onCollapse={foldComposer}
            content={composer}
            onChange={setComposer}
            // While an AI draft is being written the editor holds the agent's NOTE, not a reply.
            // While a send waits or is out, the shortcut is not another send — nor while the
            // notice above says no reply can be sent (the buttons are off for the same reason).
            onSubmit={
              aiBusy || submitting || attachingTemplateFiles || blockDescribedBy
                ? undefined
                : onSend
            }
            onImageFiles={addImageFiles}
            placeholder={replyPlaceholder}
            minHeight={sizing.editorMinHeight}
            maxHeight={sizing.editorMaxHeight}
            transparent
            // Read-only from the press of Send until it settles: what is typed meanwhile would
            // not be in the reply, and the clear after it is out would wipe it.
            locked={aiBusy || submitting}
            className={`rounded-none border-0 shadow-none ${restEditorClass} ${
              aiBusy || submitting ? 'pointer-events-none opacity-60' : ''
            }`}
          />
        ) : null}
        {/* The agent's signature is appended by the server on send (email channels only, the
            same ones that show addressing). Shown here, outside the editor, so it is always
            visible, cannot be edited or deleted per reply, and never doubles when an AI draft
            or KB answer replaces the text. Edited only in Settings › Profile. */}
        {composerMode === 'reply' && recipientDraft && !atRest && <SignatureReviewNotice />}
        {composerMode === 'reply' && recipientDraft && !atRest && user?.signature?.trim() && (
          // One line (2026-10-29): the full block took four lines of the conversation's room. The
          // whole signature is in the hover title and goes out in full on send.
          <ComposerSignature signature={user.signature} />
        )}
        {composerMode === 'note' && (
          <RichTextEditor
            key={`note-${restGeneration}`}
            ref={noteEditorRef}
            onCollapse={foldComposer}
            content={composer}
            onChange={setComposer}
            onSubmit={submitting || attachingTemplateFiles ? undefined : onSend}
            onImageFiles={addImageFiles}
            placeholder="Internal note — only visible to your colleagues…"
            minHeight={sizing.editorMinHeight}
            maxHeight={sizing.editorMaxHeight}
            transparent
            locked={submitting}
            className={`rounded-none border-0 shadow-none ${restEditorClass} ${
              submitting ? 'pointer-events-none opacity-60' : ''
            }`}
          />
        )}

        {/* Toolbar */}
        <div
          data-testid="composer-tools"
          className={`flex flex-wrap items-center gap-[5px] px-[9px] py-1.5 border-t ${composerMode === 'note' ? 'border-note-line' : 'border-hair'} ${
            atRest ? '!flex-nowrap !gap-1 !p-0 !border-0 flex-none' : PHONE_TOOLS
          }`}
        >
          {composerMode === 'reply' && (
            // `contents`: no box of its own, so the toolbar lays the AI controls out as before. At
            // rest on a phone only the AI draft button shows, pill-sized.
            <span className={`contents ${atRest ? AI_AT_REST : ''}`}>
              <ComposerAiActions
                // Keyed so switching conversations REMOUNTS it: the undo buffer holds
                // the previous conversation's draft, and restoring that into a
                // different customer's reply would be a cross-thread text leak.
                key={message.id}
                messageId={message.id}
                composer={composer}
                setComposer={setComposer}
                disabled={submitting}
                onApplied={(source, draft) => {
                  onAiSourceChange?.(source, draft);
                  setTimeout(() => richEditorRef.current?.focus(), 0);
                }}
                onBusyChange={(busy) => {
                  aiActiveRef.current = busy;
                  setAiBusy(busy);
                }}
              />
            </span>
          )}
          {/* Translate sits with the other reply tools, labelled — as an icon at the end of the
              formatting row it went unnoticed. It replaces the reply in place; Undo restores it. */}
          {composerMode === 'reply' && !atRest && (
            <TranslateButton
              getText={() => richEditorRef.current?.getTranslationText() ?? ''}
              onTranslated={(translated) => richEditorRef.current?.applyTranslation(translated)}
              clearable={false}
              // While an AI draft is being written the editor holds the agent's note: translating
              // it then made the draft land on changed text and be refused.
              disabled={submitting || aiBusy}
              label={isPhone ? undefined : 'Translate'}
              buttonClassName={`${IBTN} !w-auto !h-auto max-sm:!w-9 max-sm:justify-center max-sm:!px-0`}
            />
          )}
          {composerMode === 'reply' && !atRest && <span aria-hidden className={TOOL_DIVIDER} />}
          {composerMode === 'reply' && !atRest && (
            <TemplatePicker
              use="thread"
              manage
              onPick={(template) => void insertTemplate(template)}
              disabled={submitting}
              triggerClassName={`${IBTN} h-auto`}
              iconOnly={isPhone}
            />
          )}
          {withTip(
            'Attach files',
            <label
              className={`${IBTN} cursor-pointer max-sm:w-9 max-sm:justify-center max-sm:px-0 ${atRest ? 'hidden' : ''}`}
              data-testid="composer-attach"
            >
              <Paperclip className="w-3 h-3 max-sm:w-4 max-sm:h-4" />
              {/* Icon only on a phone (v4 mobile); the name stays for screen readers. */}
              {isPhone ? <span className="sr-only">Attach</span> : 'Attach'}
              <input
                type="file"
                multiple
                onChange={handleFileSelect}
                className="hidden"
                disabled={submitting}
              />
            </label>
          )}
          {composerMode === 'reply' && !atRest && <span aria-hidden className={TOOL_DIVIDER} />}
          {composerMode === 'reply' &&
            withTip(
              'Search knowledge base',
              <Button
                variant="ghost"
                onClick={onOpenSimilarMessages}
                className={`${IBTN} h-auto ${atRest ? 'hidden' : ''}`}
              >
                <BookOpen className="w-3 h-3" />
                {isPhone ? <span className="sr-only">KB</span> : 'KB'}
              </Button>
            )}
          <span className={`flex-1 ${atRest ? 'hidden' : ''}`} />
          {composerMode === 'reply' && !atRest && onSendWith && onSendPick && sendActions ? (
            <ComposerSendButton
              action={sendAction}
              actions={sendActions}
              onSend={onSendWith}
              onPick={onSendPick}
              submitting={submitting}
              disabled={sendDisabled}
              title={sendTitle}
              describedBy={blockDescribedBy}
            />
          ) : (
            <ComposerPlainSend
              atRest={atRest}
              draftEmpty={draftEmpty}
              openForReview={openForReview}
              onSend={onSend}
              sendDisabled={sendDisabled}
              sendTitle={sendTitle}
              composerMode={composerMode}
              submitting={submitting}
              describedBy={blockDescribedBy}
            />
          )}
        </div>
      </div>

      {attachingTemplateFiles && !atRest && (
        <p role="status" className="mt-1.5 text-[11.5px] text-muted-foreground">
          Attaching template files…
        </p>
      )}
      {templateError && !atRest && (
        <p role="alert" className="mt-1.5 text-[11.5px] text-destructive">
          {templateError}
        </p>
      )}

      {/* Selected files */}
      {selectedFiles.length > 0 && !atRest && (
        <ComposerFileChips
          selectedFiles={selectedFiles}
          handleRemoveFile={handleRemoveFile}
          disabled={submitting}
        />
      )}
      {/* While a reply is typed, Send ▾ carries the resolve choices: the row returns when the
          box is empty again (owner, 2026-10-29). Text only: an address alone (Reply to this
          message) leaves Send disabled, so hiding the row then left no way to resolve — as does a
          channel block (WhatsApp's 24-hour window), which disables Send ▾ too. */}
      {isBlankRichText(composer) || sendBlockedReason ? decisions : null}
    </div>
  );
}
