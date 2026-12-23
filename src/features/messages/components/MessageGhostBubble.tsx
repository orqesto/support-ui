import { FILE_ABSENCE_WARNING } from '@/components/shared/FileAbsenceWarning';
import { useState } from 'react';
import { Sparkles, BookOpen } from 'lucide-react';
import { TranslateButton } from '@/components/shared/TranslateButton';
import { Spinner } from '@/components/ui/Spinner';
import { Button } from '@/components/ui/Button';
import { offlineWarning, type OfflineMark } from '@/lib/offlineTranslation';
import { stripHtml } from '@/lib/stripHtml';

/**
 * The preview with its paragraphs kept (owner 2026-12-01: a rule reply showed as one block): block
 * tags, <br> and line breaks become line breaks; each line is stripped and squeezed like stripHtml.
 */
export const previewWithParagraphs = (html: string): string =>
  (html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6])>/gi, '\n\n')
    .split(/\n/)
    .map((line) => stripHtml(line))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
import {
  ghostCaption,
  CC_ONLY_WARNING,
  insertSourceOf,
  PHONE_THREAD_AVATAR,
  PHONE_THREAD_BUBBLE,
  PHONE_THREAD_COL_OUT,
  PHONE_THREAD_ROW,
  type GhostOption,
} from './messageDetailConstants';
import { DraftSource, draftSourceHref } from './DraftSource';
import type { NoReplyKind } from './noReplyMarker';
import { GHOST_TONE, autoStatusText, ghostToneOf } from './ghostAutoStatus';
import { useRuleDraftRefresh } from './messageDetail/useRuleDraftRefresh';
import { withdrawnReplyNote } from './liveStoredDraft';
import type { DraftWithdrawnReason } from '@/types';

type Props = {
  aiLoading: boolean;
  ghostVisible: boolean;
  ghostOption: GhostOption | null;
  autoReply: { sent?: boolean } | undefined;
  composer: string;
  composerMode: 'reply' | 'note';
  resolved: boolean;
  /**
   * The last message in the thread is ours (an agent's or the auto-reply's reply): the stored
   * draft answered an email that has been answered, so nothing is suggested until the customer
   * writes again.
   */
  answered?: boolean;
  /**
   * The customer's latest email only thanked or confirmed (backend noReplyNeeded.ts): no AI draft
   * was made on purpose — said instead of "No suggestion found". To reply anyway the agent types
   * what they want to say and presses AI draft (owner 2026-11-20: the KB dialog and AI draft from an
   * empty editor write nothing for such an email).
   */
  noReplyNeeded?: boolean;
  /** With `noReplyNeeded`: why — `not_asked_of_us` = we were only on Cc. Absent = thanks. */
  noReplyKind?: NoReplyKind;
  alternativeCount: number;
  onGhostClick: (answer: string, source: string) => void;
  onShowAlternatives: () => void;
  /** The thread's conversation id — enables "Refresh" on a rule draft badged `ruleChanged`. */
  conversationId?: number;
  /** The stored reply was withdrawn (served `draftWithdrawn`): said instead of "No suggestion found". */
  withdrawnReason?: DraftWithdrawnReason | null;
};

/**
 * No draft: why — the customer only thanked (`marked`), the reply was withdrawn (`withdrawn`, its
 * words from withdrawnReplyNote), or nothing was found.
 */
const emptyNote = (marked: boolean, kind?: NoReplyKind, withdrawn?: string | null) => (
  <div className={`flex flex-row-reverse items-start gap-[9px] w-full ${PHONE_THREAD_ROW}`}>
    <div
      className={`grid place-items-center mt-px w-[21px] h-[21px] rounded-full border border-dashed border-ai-line flex-none ${PHONE_THREAD_AVATAR}`}
    >
      <Sparkles className="w-3 h-3 text-ai" />
    </div>
    <div className="rounded-xl px-[13px] py-[9px] border border-dashed border-ai-line text-[11.5px] leading-relaxed text-muted-foreground">
      {marked && kind === 'not_asked_of_us'
        ? 'No reply needed — our team was only copied and nothing was asked of us. To reply anyway, type what you want to say and press AI draft.'
        : marked
          ? 'No reply needed — the customer only thanked or confirmed. To reply anyway, type what you want to say and press AI draft.'
          : (withdrawn ?? (
              <>
                {'No suggestion found — use the '}
                <BookOpen className="inline-block w-3 h-3 mx-0.5 align-[-1px]" />
                <span className="font-mono text-[10px]">KB</span> button to search manually
              </>
            ))}
    </div>
  </div>
);

export function MessageGhostBubble({
  aiLoading,
  ghostVisible,
  ghostOption,
  autoReply,
  composer,
  composerMode,
  resolved,
  answered = false,
  noReplyNeeded = false,
  noReplyKind,
  alternativeCount,
  onGhostClick,
  onShowAlternatives,
  conversationId,
  withdrawnReason,
}: Props) {
  // The draft as translated for the agent to read (the insert stays the original), and the
  // draft it belongs to: a new draft shows its own text again.
  const [translated, setTranslated] = useState<{
    of: string;
    text: string;
    offline?: OfflineMark;
  } | null>(null);
  // A keyword rule's kept draft badged `ruleChanged`: the rule was edited since it was written —
  // "Refresh" re-writes it from the rule as it is now (BE refresh-rule-draft).
  const ruleDraft = useRuleDraftRefresh(conversationId ?? 0);
  const empty = !composer || composer === '<p></p>';
  const zoneOpen = empty && composerMode === 'reply' && !resolved && !answered;
  const showZone = !autoReply?.sent && zoneOpen;
  // An auto-reply on an EARLIER email hides suggestions, but not the note for the customer's latest
  // thank-you — the note only (no spinner, no draft).
  if (!showZone)
    return zoneOpen && noReplyNeeded && !ghostOption ? emptyNote(true, noReplyKind) : null;
  // No draft on purpose: the note, not the similar-search spinner (aiLoading) first.
  if (noReplyNeeded && !ghostOption) return emptyNote(true, noReplyKind);

  if (aiLoading) {
    return (
      <div className={`flex flex-row-reverse items-start gap-[9px] w-full ${PHONE_THREAD_ROW}`}>
        <div
          className={`grid place-items-center mt-px w-[21px] h-[21px] rounded-full border border-dashed border-ai-line flex-none ${PHONE_THREAD_AVATAR}`}
        >
          <Spinner size={12} className="text-ai" />
        </div>
        <div className="rounded-xl px-[13px] py-[11px] border border-dashed border-ai-line text-[12.5px] leading-relaxed">
          <span className="text-muted-foreground">Generating suggestion…</span>
        </div>
      </div>
    );
  }

  if (!aiLoading && !ghostOption)
    return emptyNote(false, undefined, withdrawnReplyNote(withdrawnReason));

  if (!ghostVisible || !ghostOption) return null;

  const tone = GHOST_TONE[ghostToneOf(ghostOption)];
  const statusText = autoStatusText(ghostOption);
  const pillClass = `inline-flex items-center h-[17px] px-1.5 rounded-[5px] border ${tone.badge} text-[9.5px] tracking-[0.09em] font-semibold uppercase`;
  const pillText =
    ghostOption.ruleName !== undefined
      ? 'Rule'
      : ghostOption.insertSource === 'knowledge_base'
        ? 'KB'
        : ghostOption.type === 'documentation'
          ? 'Docs'
          : ghostOption.type;
  const shownTranslation = translated?.of === ghostOption.answer ? translated.text : null;

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={(event) => {
        // Selecting text in the card or its source ends in a click here: that is not an insert.
        const selection = window.getSelection();
        if (selection?.toString() && event.currentTarget.contains(selection.anchorNode)) return;
        onGhostClick(ghostOption.answer, insertSourceOf(ghostOption));
      }}
      // Only Enter on the bubble itself inserts it: Enter on its "+N more" button is that
      // button's press, and inserting first replaced the reply as a side effect.
      onKeyDown={(event) =>
        event.target === event.currentTarget &&
        event.key === 'Enter' &&
        onGhostClick(ghostOption.answer, insertSourceOf(ghostOption))
      }
      // v3: an outbound-side row in the AI role — dashed teal, so it can never be mistaken for
      // a reply that was actually sent.
      className={`flex flex-row-reverse items-start gap-[9px] w-full group cursor-pointer focus-visible:outline-none ${PHONE_THREAD_ROW}`}
    >
      <div
        className={`grid place-items-center mt-px w-[21px] h-[21px] rounded-full border border-dashed ${tone.line} ${tone.text} flex-none ${PHONE_THREAD_AVATAR}`}
      >
        <Sparkles className="w-3 h-3" />
      </div>
      <div className={`flex flex-col items-end gap-1 min-w-0 max-w-[90%] ${PHONE_THREAD_COL_OUT}`}>
        <div
          className={`flex flex-wrap justify-end items-center gap-1.5 font-display text-[10.5px] tracking-[0.03em] ${tone.text}`}
        >
          {/* An automatic reply that was not sent: what became of it, in its own colour. */}
          {statusText && (
            <span
              className={`inline-flex items-center h-[17px] px-1.5 rounded-[5px] border ${tone.badge} text-[9.5px] tracking-[0.05em] font-semibold`}
            >
              {statusText}
            </span>
          )}
          {ghostOption.docSource ? (
            // A new tab: the thread and a half-written reply stay where they are.
            <a
              href={draftSourceHref(ghostOption.docSource)}
              target="_blank"
              rel="noopener noreferrer"
              title="Open the document this was written from"
              onClick={(event) => event.stopPropagation()}
              className={`${pillClass} underline`}
            >
              {pillText}
            </a>
          ) : (
            <span className={pillClass}>{pillText}</span>
          )}
          {/* The pill already names the type; the caption carries what the pill cannot. */}
          <span>{ghostCaption({ ...ghostOption, ccCheck: undefined })}</span>
          {ghostOption.ccCheck && (
            <span className="text-warning" data-testid="cc-only-warning">
              {CC_ONLY_WARNING}
            </span>
          )}
          {ghostOption.fileAbsenceWarning && (
            <span className="text-warning" data-testid="file-absence-warning">
              {FILE_ABSENCE_WARNING}
            </span>
          )}
          {ghostOption.ruleChanged === true && conversationId !== undefined && (
            <>
              <span className="inline-flex items-center h-[17px] px-1.5 rounded-[5px] border border-warning/40 text-[9.5px] tracking-[0.05em] font-semibold text-warning">
                Rule changed
              </span>
              <Button
                variant="ghost"
                size="sm"
                isLoading={ruleDraft.refreshing}
                onClick={(event) => {
                  event.stopPropagation();
                  void ruleDraft.refresh();
                }}
                className="p-0 h-auto text-[10.5px] font-display text-ai hover:text-ai/80 underline transition-colors"
              >
                Refresh
              </Button>
              {ruleDraft.failed && (
                <span className="text-[10px] text-muted-foreground">refresh failed</span>
              )}
            </>
          )}
          {alternativeCount > 1 && (
            <Button
              variant="ghost"
              size="sm"
              onClick={(event) => {
                event.stopPropagation();
                onShowAlternatives();
              }}
              className="p-0 h-auto text-[10.5px] font-display text-ai hover:text-ai/80 underline transition-colors"
            >
              +{alternativeCount - 1} more
            </Button>
          )}
          {/* Translate, as on every customer message — to read it; the insert stays the original.
            Its clicks and keys are its own, never the card's insert. */}
          <div
            className="flex-none"
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => event.stopPropagation()}
          >
            <TranslateButton
              key={ghostOption.answer}
              text={stripHtml(ghostOption.answer)}
              readOnly
              onTranslated={(content, _subject, _language, offline) =>
                setTranslated({ of: ghostOption.answer, text: content, offline })
              }
              onCleared={() => setTranslated(null)}
            />
          </div>
        </div>
        {ghostOption.declinedWhy && (
          <p
            className="text-[11px] leading-snug text-muted-foreground text-right"
            data-testid="declined-why"
          >
            <span className="sr-only">Why the check did not confirm it: </span>
            {ghostOption.declinedWhy}
          </p>
        )}
        <div
          className={`rounded-xl px-[13px] py-[11px] border border-dashed ${tone.line} bg-transparent text-muted-foreground ${tone.hover} group-hover:text-foreground text-[13.5px] leading-[1.62] text-left whitespace-pre-line transition-colors ${PHONE_THREAD_BUBBLE}`}
        >
          {/* Preview only — suggestions are rich text, so the raw markup would
              otherwise show as literal "<p>Hello…</p>". The click handler above
              still passes the ORIGINAL html, which is what the composer wants. */}
          {shownTranslation ?? previewWithParagraphs(ghostOption.answer)}
          {shownTranslation !== null && (
            <span className="block mt-1 text-[10.5px] italic">
              Machine translation, to read — the original is inserted
            </span>
          )}
          {shownTranslation !== null && translated?.offline && (
            <span role="note" className="block mt-1 text-[10.5px] font-semibold text-warning">
              {offlineWarning(translated.offline)}
            </span>
          )}
          <span
            className={`block mt-2 font-display text-[10px] tracking-[0.09em] uppercase font-semibold ${tone.text}`}
          >
            Tap to insert into reply
          </span>
        </div>
        {ghostOption.docSource && ghostOption.docSource.chunkIds.length > 0 && (
          <DraftSource key={ghostOption.answer} source={ghostOption.docSource} />
        )}
      </div>
    </div>
  );
}
