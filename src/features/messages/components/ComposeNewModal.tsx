import { useState, useEffect, useRef, useMemo, useCallback, type FormEvent } from 'react';
import { useUnsentDraft } from '@/hooks/useUnsentDraft';
import { toast } from '@/lib/toast';
import { RestoredDraftNotice } from '@/components/shared/RestoredDraftNotice';
import { useNavigate } from 'react-router-dom';
import { Paperclip, Send, X } from 'lucide-react';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { Input } from '@/components/ui/Input';
import { parseTypedAddresses } from './RecipientFields';
import RichTextEditor, { type RichTextEditorHandle } from '@/components/shared/LazyRichTextEditor';
import { messageService } from '@/services/message.service';
import { integrationsService } from '@/services/integrations.service';
import { isMicrosoftSource, MICROSOFT_LABEL } from '@/lib/mailSource';
import { logger } from '@/lib/logger';
import { isBlankRichText } from '@/lib/stripHtml';
import { TranslateButton } from '@/components/shared/TranslateButton';
import { useAiConfigured } from '@/hooks/useAiConfigured';
import { useAiDraftsOff } from '@/features/settings/shell';
import { ComposeNewAiDraft, type ComposeAiNote } from './ComposeNewAiDraft';
import { COMPOSER_SEND, COMPOSER_TOOL, SEND_SHORTCUT } from './messageDetailConstants';
import { TemplatePicker } from '@/components/shared/TemplatePicker';
import { useComposerTemplates } from './composer/useComposerTemplates';

// The addressing rows' names, as in a mail client: small, muted, one column wide.
const ROW_LABEL = 'w-14 shrink-0 text-xs text-muted-foreground';

type ComposeSource = { id: number; name: string; type: string; addresses?: string[] };

/*
  From lists each address a source sends from (reply from alias, 2026-12-02): one option per source
  × address, valued `${id}|${address}`. A source with no readable addresses — or a backend that does
  not send them — keeps today's single option (its id). The first address is the source's main one:
  picking it sends no `fromAddress`, exactly as before.
*/
const fromOptionsOf = (src: ComposeSource) =>
  src.addresses && src.addresses.length > 0
    ? src.addresses.map((address) => ({
        value: `${src.id}|${address}`,
        label: `${address} (${src.name})`,
      }))
    : [{ value: String(src.id), label: `${src.name} (${src.type})` }];

type Props = {
  open: boolean;
  onClose: () => void;
};

// V1 compose-new modal: pick an email-capable source, fill To/Subject/Body,
// optionally attach files, send. On success we navigate to the conversation
// the BE created so the agent can see the message in context.
//
// Source dropdown lists only enabled email/gmail integrations. The BE picks
// the destination department from the source's link table (isDefault first).
export const ComposeNewModal = ({ open, onClose }: Props) => {
  const navigate = useNavigate();
  const editorRef = useRef<RichTextEditorHandle>(null);
  const formRef = useRef<HTMLFormElement>(null);
  // Where AI draft's Undo renders: after Translate, beside the spacer, so its reserved (empty)
  // slot is not a hole between two chips.
  const [undoSlot, setUndoSlot] = useState<HTMLSpanElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [sources, setSources] = useState<ComposeSource[]>([]);
  const [sourcesLoading, setSourcesLoading] = useState(false);
  const [sourcesError, setSourcesError] = useState<string | null>(null);

  const [messageSourceId, setMessageSourceId] = useState<number | null>(null);
  // An address of that source other than its main one; null = the main one (no `fromAddress`).
  const [fromAddress, setFromAddress] = useState<string | null>(null);
  const pickFrom = (value: string) => {
    // `${id}|${address}`: cut at the FIRST '|' — the id is digits, while an address's local part
    // may itself hold a '|'.
    const cut = value.indexOf('|');
    const id = cut < 0 ? value : value.slice(0, cut);
    const address = cut < 0 ? '' : value.slice(cut + 1);
    const source = sources.find((src) => src.id === Number(id));
    setMessageSourceId(source ? source.id : null);
    setFromAddress(source && address && address !== source.addresses?.[0] ? address : null);
  };
  const [to, setTo] = useState('');
  // Comma/space separated, parsed on submit. Revealed on demand — most outbound
  // mail is to one person and a permanently-open pair of empty fields is noise.
  const [cc, setCc] = useState('');
  const [bcc, setBcc] = useState('');
  const [showCcBcc, setShowCcBcc] = useState(false);
  const [subject, setSubject] = useState('');
  const [content, setContent] = useState('');
  const [files, setFiles] = useState<File[]>([]);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // An AI draft is about to replace the editor: lock it, and Send, until it lands.
  const [aiBusy, setAiBusy] = useState(false);
  const [aiNote, setAiNote] = useState<ComposeAiNote | null>(null);
  const { aiConfigured } = useAiConfigured();
  const { off: aiDraftsOff } = useAiDraftsOff();
  // A disabled button shows no hover title, so the editor itself says how AI draft works here.
  const messagePlaceholder =
    aiConfigured && !aiDraftsOff
      ? 'Write your message… Or jot down what to say and press AI draft to turn it into a ready-to-send email.'
      : 'Write your message…';

  // Already only enabled email sources the agent may send from (see the loader below).
  const emailSources = sources;

  /*
    Which compose this is: a new one on every open and close, and on a discarded or sent-elsewhere
    draft. A template's files that finish downloading after it changed are not attached — they
    would go out with a different message (owner 2026-11-24: Templates in Compose new).
  */
  const [composeSession, setComposeSession] = useState(0);
  const { templateError, insertTemplate, attachingTemplateFiles } = useComposerTemplates({
    sessionKey: composeSession,
    selectedFiles: files,
    setComposer: setContent,
    richEditorRef: editorRef,
    onFilesChange: setFiles,
  });

  // Reset form whenever the modal opens. Avoids stale state on second open.
  useEffect(() => {
    setComposeSession((prev) => prev + 1);
    if (!open) return;
    setTo('');
    setCc('');
    setBcc('');
    setShowCcBcc(false);
    setSubject('');
    setContent('');
    setFiles([]);
    setError(null);
    setAiBusy(false);
    setFromAddress(null);
  }, [open]);

  /*
    Unsent mail survives a closed dialog or a page change (this browser only, useUnsentDraft).
    Declared after the reset above: on open, the reset runs first and the restore lands on top.
    The From mailbox comes back too — but only one the agent may still send from.
  */
  const restoredSourceRef = useRef<number | null>(null);
  // Files are not kept: the notice asks for them again.
  const [restoredFiles, setRestoredFiles] = useState(0);
  const draftValue = useMemo(
    () => ({ messageSourceId, to, cc, bcc, subject, content, files: files.length }),
    [messageSourceId, to, cc, bcc, subject, content, files.length]
  );
  const draftBlank =
    !to.trim() && !cc.trim() && !bcc.trim() && !subject.trim() && isBlankRichText(content);
  const restoreDraft = useCallback(
    (data: Partial<typeof draftValue>) => {
      setTo(typeof data.to === 'string' ? data.to : '');
      setCc(typeof data.cc === 'string' ? data.cc : '');
      setBcc(typeof data.bcc === 'string' ? data.bcc : '');
      setShowCcBcc(Boolean(data.cc || data.bcc));
      setSubject(typeof data.subject === 'string' ? data.subject : '');
      setContent(typeof data.content === 'string' ? data.content : '');
      setRestoredFiles(typeof data.files === 'number' ? data.files : 0);
      const sourceId = typeof data.messageSourceId === 'number' ? data.messageSourceId : null;
      restoredSourceRef.current = sourceId;
      if (sourceId !== null && sources.some((src) => src.id === sourceId)) {
        setMessageSourceId(sourceId);
        // Another source's alias never rides on this one: its main address.
        setFromAddress(null);
      }
    },
    [sources]
  );
  const unsentDraft = useUnsentDraft({
    scope: open ? 'compose-new' : null,
    value: draftValue,
    isBlank: draftBlank,
    restore: restoreDraft,
    onSentElsewhere: () => {
      clearFields();
      toast.info('This message was sent from another tab.');
    },
  });
  function clearFields() {
    setComposeSession((prev) => prev + 1);
    restoredSourceRef.current = null;
    setTo('');
    setCc('');
    setBcc('');
    setShowCcBcc(false);
    setSubject('');
    setContent('');
    // The files belonged to the discarded / already-sent message (review 1.1.330 F2).
    setFiles([]);
    setRestoredFiles(0);
  }
  const discardDraft = () => {
    unsentDraft.clearDraft();
    clearFields();
  };

  // Lazy-load sources on open. Cached at the component level — re-opens within
  // the same session reuse the previously fetched list.
  //
  // Only the sources this agent may send from (a mailbox whose department they cannot reach was
  // offered and then refused on Send). A backend without that list (404) answers null: fall back
  // to every enabled email source, as before.
  useEffect(() => {
    if (!open) return;
    if (sources.length > 0) return;
    setSourcesLoading(true);
    setSourcesError(null);
    const load = async (): Promise<ComposeSource[]> => {
      const sendable = await messageService.getComposeSources();
      if (sendable) return sendable;
      const response = await integrationsService.getAll();
      if (!response.success || !response.data) {
        throw new Error(response.error ?? 'Failed to load sources');
      }
      return response.data
        .filter((src) => src.enabled && (src.type === 'email' || src.type === 'gmail'))
        .map((src) => ({
          id: src.id,
          name: src.name,
          type: isMicrosoftSource(src) ? MICROSOFT_LABEL : src.type,
        }));
    };
    load()
      .then((loaded) => {
        setSources(loaded);
        const restoredSource = loaded.find((src) => src.id === restoredSourceRef.current);
        if (restoredSource) setMessageSourceId(restoredSource.id);
        else if (loaded[0]) setMessageSourceId(loaded[0].id);
        setFromAddress(null);
      })
      .catch((err: unknown) => {
        logger.error('[ComposeNewModal] failed to load sources', err);
        setSourcesError('Failed to load sources');
      })
      .finally(() => setSourcesLoading(false));
  }, [open, sources.length]);

  const handleFilesPicked = (event: React.ChangeEvent<HTMLInputElement>) => {
    const picked = event.target.files;
    if (!picked) return;
    const next = [...files, ...Array.from(picked)];
    setFiles(next);
    // Reset the input so picking the same file twice re-fires onChange.
    event.target.value = '';
  };

  const removeFile = (index: number) => {
    setFiles((prev) => prev.filter((_, idx) => idx !== index));
  };

  // The option shown: the source's chosen address, else its main one (or its single option).
  const shownSource = sources.find((src) => src.id === messageSourceId);
  const fromValue = shownSource
    ? shownSource.addresses?.length
      ? `${shownSource.id}|${fromAddress ?? shownSource.addresses[0]}`
      : String(shownSource.id)
    : '';

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    // ⌘⇧↵ submits the form directly: a template's files still downloading would be left out.
    if (attachingTemplateFiles) return;
    setError(null);

    if (!messageSourceId) {
      setError('Pick a source to send from');
      return;
    }
    const toList = parseTypedAddresses(to);
    if (toList.length === 0) {
      setError('Recipient email is required');
      return;
    }
    if (!subject.trim()) {
      setError('Subject is required');
      return;
    }
    // Require real text — markup-only bodies (`<p></p>`, `<p><br></p>`, an inline
    // image with no text) must not be sent even when attachments are attached.
    if (isBlankRichText(content)) {
      setError('Add a message — attachments alone can’t be sent');
      return;
    }

    setSubmitting(true);
    // No idempotency key on a new mail: the kept copy is held off while it is out, so a send that
    // lands after the dialog closed can never come back as "unsent" and go out twice.
    const draftSend = unsentDraft.beginSend();
    try {
      const response = await messageService.composeNew({
        messageSourceId,
        // Only an address of the source it goes from (never one left over from another source).
        ...(fromAddress && shownSource?.addresses?.includes(fromAddress) && { fromAddress }),
        to: toList,
        cc: parseTypedAddresses(cc),
        bcc: parseTypedAddresses(bcc),
        subject: subject.trim(),
        content: content.trim(),
        attachments: files.length > 0 ? files : undefined,
      });

      if (response.success && response.data) {
        draftSend.settle(true);
        logger.info('[ComposeNewModal] sent', {
          conversationId: response.data.conversationId,
        });
        onClose();
        // Take the agent to the conversation they just created so they can
        // verify and follow up.
        navigate(`/threads?messageId=${response.data.conversationId}`);
      } else {
        draftSend.settle(false);
        setError(response.error ?? response.message ?? 'Failed to send');
      }
    } catch (err) {
      draftSend.settle(false);
      logger.error('[ComposeNewModal] send failed', err);
      const message = err instanceof Error && err.message ? err.message : 'Failed to send message';
      setError(message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    // `size="lg"` is the window's own width (672px). A max-w class on DialogContent only sized an
    // inner box: the window stayed 512px and the composer's rows wrapped (staging, 2026-10-19).
    <Dialog open={open} onOpenChange={(next) => !next && onClose()} size="lg" sheetOnPhone>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Compose new message</DialogTitle>
          <DialogClose onClose={onClose} />
        </DialogHeader>

        {/*
          The same composer as a thread's reply box (owner, 2026-10-19): addressing rows, the
          editor and one row of tool chips with SEND at its end, all in one framed field — not a
          form of labelled inputs with a button footer that wrapped and jumped.
        */}
        <form ref={formRef} onSubmit={handleSubmit} className="space-y-2">
          {unsentDraft.restored && (
            <RestoredDraftNotice
              label="Restored your unsent message"
              fileCount={restoredFiles}
              onDiscard={discardDraft}
            />
          )}
          <div
            data-testid="compose-field"
            className="relative rounded-[10px] border border-border bg-raised transition-[border-color,box-shadow] focus-within:border-primary focus-within:ring-[3px] focus-within:ring-primary-muted"
          >
            <div className="space-y-1 px-2 pt-2 pb-1">
              <div className="flex items-center gap-1.5">
                <span className={ROW_LABEL}>From</span>
                {sourcesLoading ? (
                  <span className="text-xs text-muted-foreground">Loading sources…</span>
                ) : sourcesError ? (
                  <span className="text-xs text-destructive">{sourcesError}</span>
                ) : emailSources.length === 0 ? (
                  <span className="text-xs text-muted-foreground">
                    No email source you can send from. An admin can add one in Settings → Connected
                    Services, or give you access to its team.
                  </span>
                ) : (
                  <Select
                    aria-label="From"
                    size="sm"
                    className="flex-1"
                    value={fromValue}
                    onChange={pickFrom}
                    disabled={submitting}
                    required
                    placeholder="Pick a source"
                    options={emailSources.flatMap(fromOptionsOf)}
                  />
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <span className={ROW_LABEL}>To</span>
                <Input
                  aria-label="To"
                  type="text"
                  placeholder="one@example.com, two@example.com"
                  value={to}
                  onChange={(event) => setTo(event.target.value)}
                  disabled={submitting}
                  className="h-7 flex-1 text-xs"
                />
                {!showCcBcc && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setShowCcBcc(true)}
                    disabled={submitting}
                    className="h-auto shrink-0 whitespace-nowrap px-1 py-0 text-xs"
                  >
                    Cc / Bcc
                  </Button>
                )}
              </div>
              {showCcBcc && (
                <>
                  <div className="flex items-center gap-1.5">
                    <span className={ROW_LABEL}>Cc</span>
                    <Input
                      aria-label="Cc"
                      type="text"
                      placeholder="one@example.com, two@example.com"
                      value={cc}
                      onChange={(event) => setCc(event.target.value)}
                      disabled={submitting}
                      className="h-7 flex-1 text-xs"
                    />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className={ROW_LABEL}>Bcc</span>
                    <Input
                      aria-label="Bcc"
                      type="text"
                      placeholder="Hidden from the other recipients"
                      value={bcc}
                      onChange={(event) => setBcc(event.target.value)}
                      disabled={submitting}
                      className="h-7 flex-1 text-xs"
                    />
                  </div>
                </>
              )}
              <div className="flex items-center gap-1.5">
                <span className={ROW_LABEL}>Subject</span>
                <Input
                  aria-label="Subject"
                  type="text"
                  placeholder="Subject"
                  value={subject}
                  onChange={(event) => setSubject(event.target.value)}
                  disabled={submitting}
                  className="h-7 flex-1 text-xs"
                />
              </div>
            </div>

            <RichTextEditor
              ref={editorRef}
              content={content}
              onChange={setContent}
              // ⌘⇧↵ sends, as in the reply box — except while an AI draft is replacing the text.
              onSubmit={aiBusy ? undefined : () => formRef.current?.requestSubmit()}
              placeholder={messagePlaceholder}
              minHeight="180px"
              maxHeight="320px"
              initiallyHidden={false}
              transparent
              // `locked`, not `editable={false}`: a non-editable editor drops its formatting row, so
              // the field shrank ~50px and the tool row jumped up while drafting or sending
              // (measured on staging, 2026-10-19). Locked blocks typing and keeps the row.
              locked={submitting || aiBusy}
              className="rounded-none border-0 border-t border-hair shadow-none"
            />

            <div
              data-testid="compose-tools"
              className="flex flex-wrap items-center gap-[7px] px-[9px] py-1.5 border-t border-hair"
            >
              <Button
                type="button"
                variant="ghost"
                onClick={() => fileInputRef.current?.click()}
                disabled={submitting}
                title="Attach files"
                className={`${COMPOSER_TOOL} h-auto`}
              >
                <Paperclip className="w-3 h-3" />
                Attach
              </Button>
              {/* The thread box's templates: Compose new starts a thread. */}
              <TemplatePicker
                use="thread"
                onPick={(template) => void insertTemplate(template)}
                disabled={submitting || aiBusy}
                triggerClassName={`${COMPOSER_TOOL} h-auto`}
              />
              <ComposeNewAiDraft
                content={content}
                setContent={setContent}
                disabled={submitting}
                onBusyChange={setAiBusy}
                onNoteChange={setAiNote}
                undoSlot={undoSlot}
              />
              <TranslateButton
                getText={() => editorRef.current?.getTranslationText() ?? ''}
                onTranslated={(translated) => editorRef.current?.applyTranslation(translated)}
                clearable={false}
                disabled={submitting || aiBusy}
                label="Translate"
                buttonClassName={`${COMPOSER_TOOL} !w-auto !h-auto`}
              />
              <span ref={setUndoSlot} className="inline-flex self-stretch" />
              <span className="flex-1" />
              <span className="font-mono text-[10.5px] text-muted-foreground hidden sm:inline">
                {SEND_SHORTCUT} send
              </span>
              <Button
                type="submit"
                variant="ghost"
                disabled={
                  submitting ||
                  aiBusy ||
                  attachingTemplateFiles ||
                  emailSources.length === 0 ||
                  !messageSourceId ||
                  parseTypedAddresses(to).length === 0 ||
                  !subject.trim() ||
                  isBlankRichText(content)
                }
                className={COMPOSER_SEND}
              >
                <Send className="w-2.5 h-2.5" />
                {submitting ? 'SENDING…' : 'SEND'}
              </Button>
            </div>
          </div>

          {/* One reserved line for AI draft's messages, so one appearing never moves the field. */}
          <p
            role="alert"
            className={`min-h-4 text-xs leading-4 ${
              aiNote?.tone === 'info' ? 'text-muted-foreground' : 'text-destructive'
            }`}
          >
            {aiNote?.text}
          </p>

          {attachingTemplateFiles && (
            <p role="status" className="text-xs text-muted-foreground">
              Attaching template files…
            </p>
          )}
          {templateError && (
            <p role="alert" className="text-xs text-destructive">
              {templateError}
            </p>
          )}

          {files.length > 0 && (
            <ul className="space-y-1">
              {files.map((file, index) => (
                <li
                  key={`${file.name}-${index}`}
                  className="flex items-center justify-between gap-2 px-3 py-1.5 text-sm rounded-md bg-muted"
                >
                  <span className="truncate">
                    <Paperclip className="inline w-3.5 h-3.5 mr-1 -mt-0.5 text-muted-foreground" />
                    {file.name}
                    <span className="ml-1 text-xs text-muted-foreground">
                      ({Math.round(file.size / 1024)} KB)
                    </span>
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => removeFile(index)}
                    disabled={submitting}
                    className="p-0 w-auto h-auto text-muted-foreground hover:text-destructive"
                    aria-label="Remove attachment"
                  >
                    <X className="w-3.5 h-3.5" />
                  </Button>
                </li>
              ))}
            </ul>
          )}

          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={handleFilesPicked}
          />

          {error && (
            <div className="p-3 text-sm rounded-md text-destructive bg-destructive/10">{error}</div>
          )}
        </form>
      </DialogContent>
    </Dialog>
  );
};
