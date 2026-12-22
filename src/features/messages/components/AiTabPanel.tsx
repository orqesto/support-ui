import { useState, useEffect, useRef } from 'react';
import { similarResultsCache } from '@/lib/similarResultsCache';
import { BookOpen, MessageSquare } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { Message } from '@/types';
import type {
  ChunkReference,
  KBAttachment,
  KBReference,
  SimilarResult,
} from '@/types/similarResult';
import { getSpamCheck, humanizeSignalFlag, spamClassLabel } from '@/lib/messageHelpers';
import { SIMILAR_RESULTS_LIMIT, SIMILAR_RESULTS_MIN_SIMILARITY } from '@/lib/constants';
import { messageService } from '@/services/message.service';
import { PILL, PILL_ACTIVE, PILL_BASE, PillText } from './suggestionSourcePill';
import { AnswerPreview } from './AnswerPreview';
import { SimilarMessagesDialog } from '@/features/messages/components/SimilarMessagesDialog';
import { Spinner } from '@/components/ui/Spinner';
import { Button } from '@/components/ui/Button';
import { useAiConfigured } from '@/hooks/useAiConfigured';
import { useAiDraftsOff } from '@/features/settings/shell';
import { logger } from '@/lib/logger';
import { documentationHref } from '@/lib/documentationLink';
import { languageName as languageNameOf } from '@/lib/languageName';
import { stripGreetingName } from '@/lib/depersonalise';
import {
  insertSourceOf,
  priorityLabel,
  toGhostOption,
  isPlainRuleDraft,
  type GhostInsertSource,
  type SuggestedAnswerMeta,
  type StoredSuggestedAnswer,
  type KBSourceRef,
} from './messageDetailConstants';
import { AnalysisDegradedHint, analysisInfoValue } from './AnalysisDegradedHint';
import { StoredDraftWarnings } from './CcOnlyWarning';
import { suggestionSublabelOf } from './aiFlagCopy';
import { writtenFromKbEntry } from './keywordRuleDraft';
import { RuleDraftChangedNotice } from './RuleDraftChangedNotice';
import { useIsWorkspaceAdmin } from '@/hooks/useIsWorkspaceAdmin';
import { isNoEmailVisitor, senderLabel } from '@/lib/visitorEmail';

// Moved to `@/types/similarResult` (modularity task F2); re-exported for existing importers.
export type { KBAttachment, SimilarResult };

type Analysis = {
  isTicketWorthy?: boolean;
  needsMoreInfo?: boolean;
  suggestedCategory?: string;
  suggestedPriority?: string;
  confidence?: number;
  summary?: string;
  /**
   * The triage AI could not judge this message (fallback, contamination, odd summary length).
   * Newer backends only; such messages no longer get `needsMoreInfo`, so "Complete" would lie.
   */
  analysisDegraded?: boolean;
};

type AutoReply = { sent?: boolean };

const isKBReference = (ref: KBReference | ChunkReference): ref is KBReference =>
  'documentationId' in ref;

/**
 * The bare address from a `Name <addr@host>` sender string, for attributing a past reply
 * to the person it was written to. Falls back to the raw value rather than hiding it —
 * an unattributed past reply is exactly what this change exists to prevent.
 */
const senderAddress = (sender?: string): string => {
  if (!sender) return 'unknown recipient';
  if (isNoEmailVisitor(sender)) return senderLabel(sender);
  return sender.match(/<([^>]+)>/)?.[1] ?? sender.trim();
};

/**
 * A source's title as the link reads it: no "Q:" prefix, no markup — and NOT cut. It used to be
 * `.slice(0, 80)`, which ended a long title mid-word with no ellipsis ("…already in tr", demo
 * 2026-10-15). The link's CSS `truncate` adds the "…" where the row runs out of room, and the
 * full title goes in its `title` tooltip.
 */
const sourceTitle = (raw: string | undefined): string | undefined => {
  if (!raw) return undefined;
  // The browser's own parser reads the markup (a one-pass tag regex leaves `<scr<b>ipt>` as
  // `<script>` — CodeQL incomplete-sanitization); its text then loses any stray angle bracket.
  // A DOMParser document is inert: nothing in it loads or runs.
  const parsed = new DOMParser().parseFromString(raw.replace(/^Q:\s*/i, ''), 'text/html');
  const text = (parsed.body.textContent ?? '').replace(/[<>]/g, '').trim();
  if (!text) return undefined;
  return text;
};

/** A knowledge-base ENTRY (Q&A pair, document, manual entry): the KB page opens it by `?id=`. */
const kbEntryHref = (id: number | undefined): string | undefined =>
  id ? `/knowledge-base?id=${id}` : undefined;

/** The check's reason for not confirming a rule's kept reply (trimmed; none when blank). */
const declinedWhyOf = (draft: {
  declined?: unknown;
  declinedWhy?: unknown;
}): string | undefined => {
  if (draft.declined !== true || typeof draft.declinedWhy !== 'string') return undefined;
  return draft.declinedWhy.trim() || undefined;
};

type ReplyOption = {
  id: string;
  label: string;
  sublabel?: string;
  /** Why the check did not confirm a rule's kept reply: muted text under the pill. */
  note?: string;
  answer: string;
  type: 'lead' | 'documentation' | 'similar';
  /** The source an insert reports, when it is not the type's default (a KB-written draft). */
  insertSource?: GhostInsertSource;
  documentationId?: number;
  /**
   * Where the source link opens. A KB hit (`source: 'documentation'` from similar-resolved) is a
   * KNOWLEDGE-BASE ENTRY id, opened by `?id=`; `?docId=…#documentation` is the uploaded
   * Documentation tab's own param and opened that empty upload tab instead (demo, 2026-10-14).
   */
  sourceHref?: string;
  documentTitle?: string;
  messageId?: number;
  content?: string;
  subject?: string | null;
  sender?: string;
  references?: KBReference[] | ChunkReference[];
  kbSources?: KBSourceRef[];
  similarity?: number;
  attachments?: KBAttachment[];
};

type Props = {
  message: Message;
  /**
   * Puts an answer into the reply. Absent where there is no composer (a closed, filtered or
   * suspicious thread): the suggestions and their sources still show, without the insert controls.
   */
  onGhostClick?: (answer: string, source: string, attachments?: KBAttachment[]) => void;
  onOptionSelect?: (answer: string, label: string, type: ReplyOption['type']) => void;
  onOptionsLoaded?: (total: number) => void;
  onLoadingChange?: (loading: boolean) => void;
  /** 'suggested' = reply block only; 'analysis' = stats/flags only; default = both */
  section?: 'suggested' | 'analysis';
  /** The stored draft answers an earlier customer email (storedDraftFreshness.ts): not offered. */
  hideStoredDraft?: boolean;
  /** Whether it is hidden is not known yet (the thread's events not read): no count meanwhile. */
  storedDraftPending?: boolean;
};

// The session cache lives in its own module (similarResultsCache.ts); re-exported for callers.
const similarResultsInFlight = new Map<number, Promise<SimilarResult[]>>();
export { similarResultsCache };

/** v4 `.k-sum-card`: the Summary and Reason cards. */
const SUM_CARD = 'rounded-[9px] border border-border bg-card px-3 py-2.5';
/** v4's small ghost label, in sentence case rather than the shouting uppercase LABEL. */
const GHOST_LABEL = 'text-[11px] font-medium text-faint-foreground';

export function AiTabPanel({
  message,
  onGhostClick,
  onOptionSelect,
  onOptionsLoaded,
  onLoadingChange,
  section,
  hideStoredDraft = false,
  storedDraftPending = false,
}: Props) {
  const spamCheck = getSpamCheck(message);
  const analysis = message.metadata?.analysis as Analysis | undefined;
  const languageName = languageNameOf(message.detectedLanguage);
  const { off: aiDraftsOff, resolved: aiDraftsKnown } = useAiDraftsOff();
  /*
    A reply a model wrote BEFORE drafts were switched off is still stored on the message, and the
    backend cannot refuse it — it is already here. So it is offered only once the setting is KNOWN
    to be on; with drafts off the agent gets the past replies and KB matches, which people wrote.
    A PLAIN keyword rule's kept reply is the team's own text, not a model's: offered either way.
    A rule's knowledge answer is model-written: hidden with drafts off like any other.
  */
  const storedSuggestion = message.metadata?.suggestedAnswer as StoredSuggestedAnswer | undefined;
  const offerStored = isPlainRuleDraft(storedSuggestion) || (aiDraftsKnown && !aiDraftsOff);
  const suggestedAnswer = offerStored && !hideStoredDraft ? storedSuggestion : undefined;
  const autoReply = message.metadata?.autoReply as AutoReply | undefined;
  const { aiConfigured } = useAiConfigured();
  const isWorkspaceAdmin = useIsWorkspaceAdmin();

  // The fetched matches as they came; the list below drops the ones the stored draft already
  // represents. Deduplicated at render, not when they arrive: whether the draft is offered can
  // change after they arrive (the thread's events decide whether it is stale, 2026-11-16), and a
  // dedup made at arrival kept a hidden draft's twin out of the list and in the count.
  const [fetchedSimilar, setFetchedSimilar] = useState<SimilarResult[]>([]);
  // The matches for THIS conversation arrived (a failed fetch never sets it): only then is a
  // count reported — before, the badge stayed unset on a failure, and it must not read 0 or 1.
  const [similarLoaded, setSimilarLoaded] = useState(false);
  const [loadingSimilar, setLoadingSimilar] = useState(true);
  useEffect(() => {
    onLoadingChange?.(loadingSimilar);
  }, [loadingSimilar, onLoadingChange]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [viewOriginal, setViewOriginal] = useState<ReplyOption | null>(null);
  const [viewKBSources, setViewKBSources] = useState<ReplyOption | null>(null);
  const [viewLeadSources, setViewLeadSources] = useState<ReplyOption | null>(null);

  useEffect(() => {
    let cancelled = false;

    setSelectedId(null);
    setSimilarLoaded(false);
    setViewOriginal(null);
    setViewKBSources(null);
    setViewLeadSources(null);

    const applyResults = (data: SimilarResult[]) => {
      if (cancelled) return;
      setFetchedSimilar(data);
      setSimilarLoaded(true);
      // Call directly so aiLoading clears even when loadingSimilar didn't change (cache hit path).
      onLoadingChange?.(false);
      // NO auto-suggest from a past reply.
      //
      // This used to drop `data[0].directReply` straight into the ghost bubble, labelled
      // "AI" like a generated draft. It is not generated: it is the verbatim reply sent to
      // whichever customer matched best, greeting and account claims included. A cold pitch
      // selling fake reviews was handed "Hello Joy, … your subscription has now been
      // cancelled" as its one-click answer — another customer's name, and a statement about
      // her account, one tap from being sent to a stranger.
      //
      // Past replies remain available below as options the agent picks deliberately, tagged
      // with the address they were written to. Only a genuinely generated answer
      // (`suggestedAnswer`, computed for THIS message) may pre-fill the composer.
    };

    const cached = similarResultsCache.get(message.id);
    if (cached) {
      setLoadingSimilar(false);
      applyResults(cached);
    } else {
      setFetchedSimilar([]);
      setLoadingSimilar(true);
      // eslint-disable-next-line @typescript-eslint/no-floating-promises
      (async () => {
        try {
          let inflight = similarResultsInFlight.get(message.id);
          if (!inflight) {
            inflight = messageService
              .getSimilarResolvedMessages(
                message.id,
                SIMILAR_RESULTS_LIMIT,
                SIMILAR_RESULTS_MIN_SIMILARITY
              )
              .then((res) => {
                const data = res.success && res.data ? res.data : [];
                similarResultsCache.set(message.id, data);
                return data;
              })
              .finally(() => {
                similarResultsInFlight.delete(message.id);
              });
            similarResultsInFlight.set(message.id, inflight);
          }
          const data = await inflight;
          applyResults(data);
        } catch (err) {
          logger.error('Failed to load similar results:', err);
        } finally {
          if (!cancelled) setLoadingSimilar(false);
        }
      })();
    }

    return () => {
      cancelled = true;
    };
    // Keyed on the conversation alone, on purpose. This is a suppression rather than the
    // bare prose comment that used to sit here, because a comment does not stop the next
    // person "fixing" the warning by pasting the missing names in.
    //
    // It fetches similar-resolved matches for a conversation, so the conversation changing
    // is its only real trigger. Everything ESLint wants added makes it worse:
    //
    //  • `suggestedAnswer.*` is read off `message.metadata`, a fresh object identity on
    //    every message update. The effect opens by clearing `selectedId` and three viewer
    //    states, so re-running when the AI answer lands — seconds after open, the common
    //    case — wipes an option the agent had already selected while reading it. Not
    //    re-running costs at worst a duplicate row in a list.
    //  • `onOptionsLoaded` / `onLoadingChange` are parent callbacks. They ARE stable today
    //    (MessageDetail passes the useState setters, MessagePanelTabs memoises its
    //    wrapper), but declaring them would put this network call at the mercy of every
    //    future parent's render hygiene: one inline arrow upstream and it refetches on
    //    every render. Stability is worth having and NOT worth depending on.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- see the note above
  }, [message.id]);

  // Deduplicate: remove entries that are already represented by the metadata suggestedAnswer
  // (same messageId or documentationId) to avoid showing the same suggestion twice.
  // Guard against undefined comparisons: only deduplicate when the suggestedAnswer
  // actually has a matching ID set — undefined !== undefined is false and would
  // incorrectly drop every documentation result when no pre-computed answer exists.
  // The knowledge-base entry the SHOWN stored answer was written from (writtenFromKbEntry), found
  // again as a match: that one match is dropped and the stored option takes its title and link.
  // Never an answer combined from several entries — a different text under the first one's id.
  const kbTwin =
    suggestedAnswer?.answer && !autoReply?.sent && writtenFromKbEntry(suggestedAnswer)
      ? fetchedSimilar.find(
          (result) =>
            result.source === 'documentation' &&
            typeof result.documentationId === 'number' &&
            result.documentationId === suggestedAnswer.referencedKBId &&
            !(result.references && result.references.length > 1)
        )
      : undefined;
  const similarResults = fetchedSimilar.filter((result) => {
    if (
      suggestedAnswer?.similarMessageId !== null &&
      suggestedAnswer?.similarMessageId !== undefined &&
      result.messageId === suggestedAnswer.similarMessageId
    )
      return false;
    if (
      suggestedAnswer?.documentationId !== null &&
      suggestedAnswer?.documentationId !== undefined &&
      result.documentationId === suggestedAnswer.documentationId
    )
      return false;
    return result !== kbTwin;
  });
  // The SAME condition the options list renders the AI answer on (below): once an auto-reply
  // was sent it is not offered, so it must not be counted — the KB tab badge and the ghost
  // bubble's "+N more" both read this number. Reported whenever it changes, once loaded.
  const hasSuggested = !!suggestedAnswer?.answer && !autoReply?.sent;
  const optionCount = (hasSuggested ? 1 : 0) + similarResults.length;
  const onOptionsLoadedRef = useRef(onOptionsLoaded);
  onOptionsLoadedRef.current = onOptionsLoaded;
  useEffect(() => {
    if (similarLoaded && !storedDraftPending) onOptionsLoadedRef.current?.(optionCount);
    // `fetchedSimilar`: every arrival of the matches is reported, as before (a parent may reset).
  }, [optionCount, similarLoaded, storedDraftPending, fetchedSimilar]);

  // While whether the stored draft is offered is not known yet, the list waits: otherwise a past
  // reply to another customer is the default option and "Use in reply" inserts it, then the draft
  // lands above it (review, 2026-11-16).
  const listLoading = loadingSimilar || storedDraftPending;

  const options: ReplyOption[] = [];

  // While whether the stored draft is offered is unknown, no option is offered at all: the list
  // waits behind its spinner (a past reply to another customer is never the default).
  if (!storedDraftPending && suggestedAnswer && !autoReply?.sent) {
    // Label, type and insert source: the SAME mapping as the thread's ghost (toGhostOption).
    const ghost = toGhostOption(suggestedAnswer as SuggestedAnswerMeta);
    const isLead = ghost?.type === 'lead';
    // Linked to a document only when it is one (a KB-written draft has none to link).
    const isDocs = suggestedAnswer.source === 'documentation';
    const matchingResult = suggestedAnswer.similarMessageId
      ? // The full list: the deduped one dropped exactly this match.
        fetchedSimilar.find((result) => result.messageId === suggestedAnswer.similarMessageId)
      : undefined;
    const leadKBDocSource = suggestedAnswer.kbSources?.find((src) => src.type === 'documentation');
    options.push({
      id: 'suggested',
      label: ghost?.label ?? 'AI',
      // "Answers the question · not sent": an unsent automatic reply is kept as this draft; a rule's names it first.
      sublabel: suggestionSublabelOf(suggestedAnswer),
      note: declinedWhyOf(suggestedAnswer),
      answer: suggestedAnswer.answer,
      type: ghost?.type ?? 'similar',
      ...(ghost?.insertSource ? { insertSource: ghost.insertSource } : {}),
      // ⛔ `referencedChunks` are DOCUMENTATION-CHUNK ids (BE messageCompletenessAnalyzer), not
      // document ids: `?docId=<chunk id>` highlighted another document or none. The document id is
      // `sourceDocumentId` (BE, 2026-10-15); a stored answer from before it carries only chunk ids
      // and opens the Documentation tab without a highlight. The chunk id stays as the option's
      // id only so the source row still renders.
      documentationId: isDocs
        ? (suggestedAnswer.sourceDocumentId ??
          suggestedAnswer.referencedChunks?.[0] ??
          suggestedAnswer.documentationId)
        : kbTwin?.documentationId,
      // With the document known, the first chunk the answer used says where in it to open.
      sourceHref: isDocs
        ? documentationHref(suggestedAnswer.sourceDocumentId, {
            chunkId: suggestedAnswer.referencedChunks?.[0],
          })
        : kbEntryHref(kbTwin?.documentationId),
      messageId: suggestedAnswer.similarMessageId,
      content: matchingResult?.content,
      subject: matchingResult?.subject,
      sender: matchingResult?.sender,
      kbSources:
        isLead && suggestedAnswer.kbSources?.length ? suggestedAnswer.kbSources : undefined,
      documentTitle: isLead ? leadKBDocSource?.title : kbTwin?.documentTitle,
    });
  }

  // Keyed on the match itself, not its place: the list is deduplicated at render, so a place can
  // shift under an option the agent selected (another customer's reply inserted). A key two
  // matches share (the same document twice) takes the place too, so it is still unique.
  const seenIds = new Set<string>();
  (storedDraftPending ? [] : similarResults).forEach((result, idx) => {
    const isPastReply = result.source !== 'documentation';
    const key = `sim-${result.messageId ?? 'none'}-${result.documentationId ?? 'none'}`;
    const id = seenIds.has(key) || key === 'sim-none-none' ? `${key}-${idx}` : key;
    seenIds.add(id);
    options.push({
      id,
      // "MSG" said nothing about whose words these are. "PAST REPLY" plus the address it
      // was sent to makes reuse a decision rather than an accident.
      label: isPastReply ? 'PAST REPLY' : 'KB',
      sublabel: isPastReply
        ? `${Math.round(result.similarity * 100)}% → ${senderAddress(result.sender)}`
        : `${Math.round(result.similarity * 100)}%`,
      // De-personalised at the point it becomes insertable text, not at render, so the
      // preview an agent reads is the same text that reaches the composer.
      answer: isPastReply ? stripGreetingName(result.directReply) : result.directReply,
      type: result.source === 'documentation' ? 'documentation' : 'similar',
      documentationId: result.documentationId,
      sourceHref: isPastReply ? undefined : kbEntryHref(result.documentationId),
      documentTitle: result.documentTitle,
      messageId: result.messageId,
      content: result.content,
      subject: result.subject,
      sender: result.sender,
      references: result.references,
      similarity: result.similarity,
      attachments: result.attachments,
    });
  });

  const activeOption = options.find((opt) => opt.id === selectedId) ?? options[0];

  /** The analysis facets, in staging's order, each only when the backend sent it. */
  const infoValue = analysisInfoValue(analysis);
  const facets: { label: string; value: string }[] = [
    ...(spamCheck ? [{ label: 'Class', value: spamClassLabel(spamCheck) }] : []),
    ...(analysis?.suggestedCategory
      ? [{ label: 'Category', value: analysis.suggestedCategory }]
      : []),
    ...(analysis?.confidence !== undefined
      ? [{ label: 'Confidence', value: `${Math.round(analysis.confidence * 100)}%` }]
      : []),
    ...(analysis?.isTicketWorthy !== undefined
      ? [{ label: 'Ticket', value: analysis.isTicketWorthy ? 'Worthy' : 'No' }]
      : []),
    ...(infoValue ? [{ label: 'Info', value: infoValue }] : []),
    // v3 "Language": the language stamped at ingestion (conversations.detected_language), shown
    // only when the backend sends it — never a guess from this client.
    ...(languageName ? [{ label: 'Language', value: languageName }] : []),
    ...(analysis?.suggestedPriority
      ? [{ label: 'Priority', value: priorityLabel(analysis.suggestedPriority) }]
      : []),
  ];

  return (
    <div className={section === 'analysis' ? 'space-y-2.5' : 'space-y-1.5'}>
      {!analysis && !spamCheck && options.length === 0 && !listLoading && (
        <p className="text-[11px] text-muted-foreground text-center py-4">No AI analysis yet</p>
      )}

      {/* Outside the options box on purpose: with nothing matched that box does not render, and
          the agent would be left wondering where the suggested reply went. */}
      {section !== 'analysis' && aiDraftsOff && (
        <p className="text-[10px] leading-snug text-muted-foreground">
          AI drafts are switched off for this workspace — suggested replies show past replies and
          knowledge-base matches only.
        </p>
      )}

      {/* Suggested reply with source switcher */}
      {section !== 'analysis' && (listLoading || options.length > 0) && (
        // v4 `.k-sr`: header + "Use in reply", the source pills, the answer, the source line.
        // ⛔ The one column is `minmax(0,1fr)`: a grid's default track is as wide as its widest
        // child's unbreakable content, which pushed the card (and the button) past the panel.
        <div
          data-testid="suggested-reply-card"
          className="grid grid-cols-[minmax(0,1fr)] gap-[9px] min-w-0 rounded-[10px] border border-border bg-card px-3 py-[11px]"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className={`flex-1 min-w-0 ${GHOST_LABEL}`}>Suggested reply</span>
            {!listLoading && activeOption && onGhostClick && (
              <Button
                variant="primary"
                size="sm"
                onClick={() =>
                  onGhostClick(
                    activeOption.answer,
                    insertSourceOf(activeOption),
                    activeOption.attachments
                  )
                }
                className="flex-none h-7 px-[9px] rounded-[7px] font-sans text-[11.5px] whitespace-nowrap"
              >
                Use in reply
              </Button>
            )}
          </div>

          {suggestedAnswer?.ruleChanged === true && (
            <RuleDraftChangedNotice conversationId={message.id} />
          )}

          {!aiConfigured && !aiDraftsOff && (
            <p className="text-[10.5px] leading-snug text-warning" data-testid="ai-off-note">
              {isWorkspaceAdmin
                ? 'Connect an AI provider in Settings to get suggested replies — showing similar messages instead.'
                : 'AI is off for this workspace, so there are no suggested replies — showing similar messages instead. Ask a workspace admin to turn AI on.'}
            </p>
          )}

          {listLoading && options.length === 0 && (
            <div className="flex items-center gap-1.5">
              <Spinner />
              <span className="text-[11px] text-muted-foreground">Loading…</span>
            </div>
          )}

          {options.length > 1 && (
            // Toggle buttons in a named group (staging's plain buttons + aria-pressed): tab roles
            // promised arrow-key movement and a tabpanel that this row does not have.
            <div
              className="flex flex-wrap gap-1.5 min-w-0"
              role="group"
              aria-label="Suggestion source"
            >
              {options.map((opt) => {
                const isActive = opt.id === (activeOption?.id ?? options[0]?.id);
                return (
                  <Button
                    key={opt.id}
                    variant="ghost"
                    aria-pressed={isActive}
                    // The name is the pill's own words ("AI 87%", "Past reply 82% j@x.net"), said
                    // explicitly: the text sits inside <PillText>, where a name check cannot see it.
                    aria-label={opt.sublabel ? `${opt.label} ${opt.sublabel}` : opt.label}
                    onClick={() => {
                      setSelectedId(opt.id);
                      onOptionSelect?.(opt.answer, opt.label, opt.type);
                    }}
                    className={`${PILL} ${isActive ? PILL_ACTIVE[opt.type] : PILL_BASE[opt.type]}`}
                  >
                    <PillText option={opt} />
                  </Button>
                );
              })}
            </div>
          )}

          {options.length === 1 && activeOption && (
            <div className="flex min-w-0">
              <span className={`${PILL} cursor-default ${PILL_BASE[activeOption.type]}`}>
                <PillText option={activeOption} />
              </span>
            </div>
          )}

          {activeOption?.note && (
            <p
              className="text-[11px] leading-snug text-muted-foreground"
              data-testid="declined-why"
            >
              <span className="sr-only">Why the check did not confirm it: </span>
              {activeOption.note}
            </p>
          )}

          {activeOption?.id === 'suggested' && <StoredDraftWarnings draft={suggestedAnswer} />}

          {activeOption && (
            <>
              <AnswerPreview
                answer={activeOption.answer}
                className="text-[13px] leading-[1.6] text-foreground"
              />
              {activeOption.documentationId && (
                <div className="pt-2 border-t border-hair flex items-center gap-1.5 text-[12px] min-w-0">
                  <BookOpen className="flex-shrink-0 w-3 h-3 text-muted-foreground" />
                  {activeOption.references && activeOption.references.length > 1 ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={(event) => {
                        event.stopPropagation();
                        setViewKBSources(activeOption);
                      }}
                      title={sourceTitle(activeOption.documentTitle)}
                      className="inline-block min-w-0 max-w-full p-0 h-auto text-[12px] text-primary hover:text-primary/80 truncate"
                    >
                      {sourceTitle(activeOption.documentTitle) ?? 'View sources'}
                    </Button>
                  ) : (
                    <Link
                      to={
                        activeOption.sourceHref ?? documentationHref(activeOption.documentationId)
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(event) => event.stopPropagation()}
                      title={sourceTitle(activeOption.documentTitle)}
                      className="min-w-0 text-[12px] text-primary hover:text-primary/80 truncate"
                    >
                      {sourceTitle(activeOption.documentTitle) ?? 'View in Knowledge Base'}
                    </Link>
                  )}
                </div>
              )}
              {activeOption.kbSources &&
                activeOption.kbSources.length > 0 &&
                !activeOption.documentationId && (
                  <div className="pt-2 border-t border-hair flex items-center gap-1.5 text-[12px] min-w-0">
                    <BookOpen className="flex-shrink-0 w-3 h-3 text-ai" />
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={(event) => {
                        event.stopPropagation();
                        setViewLeadSources(activeOption);
                      }}
                      title={
                        activeOption.kbSources.length === 1
                          ? sourceTitle(activeOption.kbSources[0].title)
                          : undefined
                      }
                      className="inline-block min-w-0 max-w-full p-0 h-auto text-[12px] text-ai hover:text-ai/80 truncate"
                    >
                      {activeOption.kbSources.length === 1
                        ? (sourceTitle(activeOption.kbSources[0].title) ?? 'View source')
                        : `Combined from ${activeOption.kbSources.length} sources (${Math.round((activeOption.kbSources.reduce((sum, source) => sum + source.similarity, 0) / activeOption.kbSources.length) * 100)}%)`}
                    </Button>
                  </div>
                )}
              {activeOption.messageId !== undefined &&
                activeOption.messageId > 0 &&
                !activeOption.documentationId &&
                !activeOption.kbSources && (
                  <div className="pt-2 border-t border-hair flex items-center gap-1.5 text-[12px]">
                    <MessageSquare className="flex-shrink-0 w-3 h-3 text-warning" />
                    {activeOption.content ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={(event) => {
                          event.stopPropagation();
                          setViewOriginal(activeOption);
                        }}
                        className="p-0 h-auto text-[12px] text-warning hover:text-warning"
                      >
                        View original message
                      </Button>
                    ) : (
                      <Link
                        to={`/threads/${activeOption.messageId}`}
                        onClick={(event) => event.stopPropagation()}
                        className="text-[12px] text-warning hover:text-warning"
                      >
                        View original message
                      </Link>
                    )}
                  </div>
                )}
            </>
          )}
        </div>
      )}

      {/* v4: a past reply was written to ANOTHER customer — said beside the card, every time it is
          the one selected. The address on its pill says to whom; this says what to check. */}
      {section !== 'analysis' &&
        !listLoading &&
        activeOption?.id.startsWith('sim-') &&
        activeOption.type === 'similar' && (
          <p
            className="text-[10.5px] leading-[1.45] text-faint-foreground"
            data-testid="past-reply-hint"
          >
            {/* Always true: the greeting strip misses many shapes ("Thanks Marta", "Dear Mr. Smith"). */}
            A reply sent to another customer. Check it for their name or account details before you
            use it.
          </p>
        )}

      {/* v4 AI tab: Summary first (what the agent reads first), then the facets, then the Reason,
          then the flags. Every field staging showed is kept; only the order and the look change. */}
      {section !== 'suggested' && analysis?.summary && (
        <div className={SUM_CARD} data-testid="ai-summary">
          <span className={GHOST_LABEL}>Summary</span>
          <p className="mt-[5px] text-[13px] leading-[1.55]">{analysis.summary}</p>
        </div>
      )}

      {section !== 'suggested' && <AnalysisDegradedHint degraded={analysis?.analysisDegraded} />}

      {section !== 'suggested' && facets.length > 0 && (
        // Two columns in a narrow panel, three once it is wide enough for three 130px facets —
        // v4's `@container (min-width:430px)`, without a container-query plugin.
        <div
          className="grid grid-cols-[repeat(auto-fill,minmax(130px,1fr))] gap-[7px]"
          data-testid="ai-facets"
        >
          {facets.map((facet) => (
            <div
              key={facet.label}
              className="min-w-0 rounded-lg border border-border bg-card px-2.5 py-[7px]"
            >
              <span className={`block mb-[3px] ${GHOST_LABEL}`}>{facet.label}</span>
              <b className="block truncate text-[13px] font-semibold text-foreground">
                {facet.value}
              </b>
            </div>
          ))}
        </div>
      )}

      {section !== 'suggested' && spamCheck?.reason && (
        <div className={SUM_CARD}>
          <span className={GHOST_LABEL}>Reason</span>
          <p className="mt-[5px] text-[12.5px] leading-[1.55] text-muted-foreground">
            {spamCheck.reason}
          </p>
        </div>
      )}

      {section !== 'suggested' && spamCheck?.redFlags && spamCheck.redFlags.length > 0 && (
        <div className="rounded-[9px] border border-destructive-line bg-destructive-muted px-3 py-[9px] text-destructive">
          <span className="text-[11px] font-medium">Red flags</span>
          <ul className="mt-[5px] pl-4 list-disc text-[12.5px] leading-[1.55]">
            {spamCheck.redFlags.map((flag: string) => (
              <li key={flag}>{humanizeSignalFlag(flag)}</li>
            ))}
          </ul>
        </div>
      )}

      {section !== 'suggested' && spamCheck?.greenFlags && spamCheck.greenFlags.length > 0 && (
        <div className="rounded-[9px] border border-success-line bg-success-muted px-3 py-[9px] text-success">
          <span className="text-[11px] font-medium">Green flags</span>
          <ul className="mt-[5px] pl-4 list-disc text-[12.5px] leading-[1.55]">
            {spamCheck.greenFlags.map((flag: string) => (
              <li key={flag}>{humanizeSignalFlag(flag)}</li>
            ))}
          </ul>
        </div>
      )}

      {viewKBSources?.references && (
        <SimilarMessagesDialog
          messageId={message.id}
          open
          onClose={() => setViewKBSources(null)}
          onSelectAnswer={
            onGhostClick
              ? (answer) => {
                  onGhostClick(answer, 'documentation');
                  setViewKBSources(null);
                }
              : undefined
          }
          preloadedSources={viewKBSources.references.filter(isKBReference).map((ref) => ({
            content: '',
            directReply: viewKBSources.answer,
            similarity: ref.similarity,
            source: 'documentation' as const,
            documentTitle: ref.documentTitle,
          }))}
          preloadedTitle="Knowledge Base Sources"
        />
      )}

      {viewLeadSources?.kbSources && viewLeadSources.kbSources.length > 0 && (
        <SimilarMessagesDialog
          messageId={message.id}
          open
          onClose={() => setViewLeadSources(null)}
          onSelectAnswer={
            onGhostClick
              ? (answer) => {
                  onGhostClick(answer, 'lead_qualification');
                  setViewLeadSources(null);
                }
              : undefined
          }
          preloadedSources={viewLeadSources.kbSources
            .filter((src) => src.type === 'documentation')
            .map((src) => ({
              content: '',
              directReply: viewLeadSources.answer,
              similarity: src.similarity,
              source: 'documentation' as const,
              documentTitle: src.title,
              documentationId: src.parentDocId ?? src.id,
            }))}
          preloadedTitle="Lead KB Sources"
        />
      )}

      {viewOriginal && (
        <SimilarMessagesDialog
          messageId={message.id}
          open
          onClose={() => setViewOriginal(null)}
          onSelectAnswer={
            onGhostClick
              ? (answer) => {
                  onGhostClick(answer, 'message');
                  setViewOriginal(null);
                }
              : undefined
          }
          preloadedSources={[
            {
              messageId: viewOriginal.messageId,
              content: viewOriginal.content ?? '',
              subject: viewOriginal.subject,
              sender: viewOriginal.sender,
              directReply: viewOriginal.answer,
              similarity: viewOriginal.similarity ?? 0,
              source: 'message' as const,
            },
          ]}
          preloadedTitle={viewOriginal.subject ?? 'Original Message'}
        />
      )}
    </div>
  );
}
