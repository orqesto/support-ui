// Over the 650-line cap — same as the sibling message components. The
// no-AI-provider note + failure toast tipped it over; splitting the source-card
// renderer out is the natural follow-up refactor.
/* eslint-disable max-lines */
import { useState, useEffect, type KeyboardEvent, type MouseEvent } from 'react';
import { documentationHref } from '@/lib/documentationLink';
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  FileText,
  Globe,
  Languages,
  Loader2,
  MessageCircle,
  Quote,
  Search,
  Sparkles,
  TrendingUp,
  User,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogClose,
  DialogFooter,
} from '@/components/ui/Dialog';
import { formatDate } from '@/lib/utils';
import { Spinner } from '@/components/ui/Spinner';
import { messageService } from '@/services/message.service';
import { useSupportedLanguages, useTranslation } from '@/hooks/useTranslation';
import { Select } from '@/components/ui/Select';
import { offlineMarkOf } from '@/lib/offlineTranslation';
import {
  OfflineTranslationDialog,
  type OfflineTranslationShown,
} from '@/components/shared/OfflineTranslationDialog';
import { toast } from '@/lib/toast';
import { isAiDraftsOffError, AI_DRAFTS_OFF_MESSAGE } from '@/lib/errorMessages';
import { useAiRefusalText } from '@/features/subscription/shell';
import { logger } from '@/lib/logger';
import { SEARCH_CUT_SHORT_COPY, searchCutShort } from '@/lib/searchCutShort';
import { AnswerPreview } from '@/features/messages/components/AnswerPreview';
import { DraftConfidence } from '@/features/messages/components/DraftConfidence';
import { isCcCheck } from '@/features/messages/components/messageDetailConstants';
import { CcOnlyWarning } from '@/features/messages/components/CcOnlyWarning';
import { FileAbsenceWarning } from '@/components/shared/FileAbsenceWarning';
import {
  coverageOf,
  notCoveredLead,
  type DraftCoverage,
} from '@/features/messages/components/draftCoverage';
import { StaleAnswerConfirm } from '@/features/messages/components/StaleAnswerConfirm';
import {
  type SimilarMessage,
  toSimilarMessages,
  getSimilarityColor,
  getSimilarityBadge,
} from './similarMessagesTypes';
import { senderLabel } from '@/lib/visitorEmail';

type SimilarMessagesDialogProps = {
  messageId: number;
  open: boolean;
  onClose: () => void;
  /**
   * Puts the chosen answer into the reply. Absent where there is no reply to put it into: the
   * sources still show for reading, without the "use" buttons.
   */
  onSelectAnswer?: (answer: string, source?: string) => void;
  preloadedSources?: SimilarMessage[];
  preloadedTitle?: string;
};

/**
 * What to tell the agent when no reply was written. Keyed by the backend's `reason`.
 *
 * 🔑 Each line names WHOSE PROBLEM IT IS, because that decides what the agent does next: a
 * content gap means write the answer, a failure on our side means try again rather than
 * assume the knowledge base is empty. They used to share one silence.
 */
/** The backend's not-covered topics, trimmed; anything that is not a non-empty string is dropped. */
const topicList = (topics: unknown): string[] =>
  Array.isArray(topics)
    ? topics
        .filter((topic): topic is string => typeof topic === 'string' && topic.trim() !== '')
        .map((topic) => topic.trim())
    : [];

const NO_ANSWER_COPY: Record<string, string> = {
  'no-sources': 'Nothing in the knowledge base matched this message, so no reply was drafted.',
  'sources-unusable':
    'The matches below are references, not answers — none of them could be turned into a reply.',
  'generation-empty':
    'The assistant was asked but returned nothing. This is a fault on our side, not an empty knowledge base — try again, and report it if it keeps happening.',
  'generation-failed':
    'The assistant could not be reached, so no reply was drafted. The sources below are still valid — try again shortly.',
  // A draft was written and rejected by the groundedness check: a KB gap the agent can close.
  'poorly-grounded':
    "No draft: the knowledge base didn't cover this well enough to write a reliable reply. Write it yourself, or add the answer to the knowledge base.",
  'search-failed': 'The search itself failed, so nothing below is a complete picture. Try again.',
  // An admin's choice, not a gap or a fault: the matches below are the whole answer by design.
  'ai-drafts-off':
    'AI drafts are switched off for this workspace, so no reply was written. These are the knowledge-base matches.',
  // The customer only thanked us (the stored verdict): nothing to answer unless the agent wants to.
  'no-reply-needed':
    'No reply needed — the customer only said thanks, so no reply was written. Type what you want to say in the reply and press AI draft.',
  // Only on Cc, nothing asked of us: a content-free decline, so no not-covered line either.
  'not-asked-of-us':
    'Our team was only copied on this email and nothing in it is asked of us, so no reply was written. The matches below are for reference.',
  'human-handoff':
    'The knowledge base directs this case to a person, so no reply was drafted. Review the thread and complete the required lookup or action.',
  default: 'No reply was drafted for this message.',
};

export const SimilarMessagesDialog = ({
  messageId,
  open,
  onClose,
  onSelectAnswer,
  preloadedSources,
  preloadedTitle,
}: SimilarMessagesDialogProps) => {
  /*
    Only the AI-generated reply can be put into a reply. Sources are internal material — notes,
    internal rules, other customers' messages — shown for reference only, never as a choice
    (support request 2026-10-20: a source could be sent to a customer by accident).
    Read-only without a handler (an inactive thread's AI/KB tab): no "Selected" badge or ring,
    and the footer just closes.
  */
  const selectable = Boolean(onSelectAnswer);
  const [loading, setLoading] = useState(false);
  const refusalText = useAiRefusalText();
  const [similarMessages, setSimilarMessages] = useState<SimilarMessage[]>(preloadedSources ?? []);
  const [expandedQuotes, setExpandedQuotes] = useState<Set<number>>(new Set());
  const [showEnglish, setShowEnglish] = useState<Record<number, boolean>>({});
  const [aiMode, setAiMode] = useState<'ai-generated' | 'search-results' | null>(null);
  // null = unknown (preloaded sources / not yet fetched); false = org has no provider.
  const [aiConfigured, setAiConfigured] = useState<boolean | null>(null);
  /**
   * WHY there is no written answer. `aiConfigured` cannot carry this: it reports whether a
   * provider exists, so it is true for a call that ran and failed. Without the distinction
   * an empty knowledge base and a model that returned nothing looked identical here — which
   * is exactly how a starved token budget presented as "the KB has nothing" on prod.
   */
  const [noAnswerReason, setNoAnswerReason] = useState<string | null>(null);
  const [aiResponse, setAiResponse] = useState<string | null>(null);
  const [aiConfidence, setAiConfidence] = useState<number>(0);
  const [aiCcCheck, setAiCcCheck] = useState<'asked' | 'unchecked' | undefined>();
  const [aiFileAbsence, setAiFileAbsence] = useState(false);
  const [aiCoverage, setAiCoverage] = useState<DraftCoverage | undefined>();
  const [aiKnowledgeAnswer, setAiKnowledgeAnswer] = useState<'none' | undefined>();
  // What the knowledge base does not answer: for the draft shown, or for the question when no
  // draft could be written ('sources-unusable'). Empty from a backend that predates it.
  const [draftNotCovered, setDraftNotCovered] = useState<string[]>([]);
  const [noAnswerNotCovered, setNoAnswerNotCovered] = useState<string[]>([]);
  // Part of the knowledge search was stopped at its time limit (searchCutShort.ts).
  const [searchCut, setSearchCut] = useState(false);
  const [translatedAiResponse, setTranslatedAiResponse] = useState<string | null>(null);
  /** The language the shown translation is IN — the picker may have moved on since. */
  const [translatedLanguageName, setTranslatedLanguageName] = useState<string | null>(null);
  /**
   * Which version of the AI reply goes into the reply: the original (the customer's language) unless
   * the agent picks the translation. A translation is for checking the meaning; replacing the
   * original with it made the agent translate the English back (support request 2026-10-20).
   */
  const [useTranslatedVersion, setUseTranslatedVersion] = useState(false);
  // The backend refused the answer (written for an earlier email): inserted only on a second click.
  const [askStale, setAskStale] = useState(false);
  const [selectedLanguage, setSelectedLanguage] = useState<string>('en');
  const { translateText, isTranslating } = useTranslation();
  const [toRead, setToRead] = useState<OfflineTranslationShown | null>(null);
  const { languages, fetchLanguages } = useSupportedLanguages();

  useEffect(() => {
    if (open) {
      void fetchLanguages();
    }
  }, [open, fetchLanguages]);

  useEffect(() => {
    if (preloadedSources) {
      setSimilarMessages(preloadedSources);
      return;
    }
    if (open && messageId) {
      // ⛔ EVERY RUN OF THIS EFFECT SPENDS MONEY — it is a billed AI generation, not a read.
      // It had no guard at all, so StrictMode's double-invoke fired two generations per
      // open in dev, and in production a re-open or a changed prop identity started a
      // second one whose LATE response overwrote the fresh one. Observed on 2026-09-01:
      // twin requests 1ms apart that disagreed — one 'ai-generated', one 'search-results'.
      let current = true;

      const fetchSuggestedAnswer = async () => {
        setLoading(true);
        try {
          const response = await messageService.getSuggestedAnswer(messageId);
          // A superseded run must not paint over the current one.
          if (!current) return;

          // Set AI mode and response
          setAiMode(response.data?.mode ?? null);
          setAiConfigured(response.data?.aiConfigured ?? true);
          setNoAnswerReason(response.data?.reason ?? null);
          setAiResponse(response.data?.aiResponse?.text ?? null);
          setAiConfidence(response.data?.aiResponse?.confidence ?? 0);
          setAiCoverage(coverageOf(response.data?.aiResponse?.coverage));
          const ccCheck = response.data?.aiResponse?.ccCheck;
          setAiCcCheck(isCcCheck(ccCheck) ? ccCheck : undefined);
          setAiFileAbsence(response.data?.aiResponse?.fileAbsenceWarning === true);
          setAiKnowledgeAnswer(response.data?.aiResponse?.knowledgeAnswer);
          setDraftNotCovered(topicList(response.data?.aiResponse?.notCovered));
          setNoAnswerNotCovered(topicList(response.data?.notCovered));
          setSearchCut(searchCutShort(response));
          // Convert sources to similar messages format for backward compatibility
          const sources = response.data?.sources ?? [];
          const converted: SimilarMessage[] = toSimilarMessages(sources);

          setSimilarMessages(converted);
        } catch (error) {
          if (!current) return;
          logger.error('Failed to fetch suggested answer:', error);
          setSimilarMessages([]);
          setAiMode(null);
          setAiConfigured(null);
          setNoAnswerReason(null);
          setAiResponse(null);
          setDraftNotCovered([]);
          setNoAnswerNotCovered([]);
          setSearchCut(false);
        } finally {
          if (current) setLoading(false);
        }
      };

      void fetchSuggestedAnswer();
      return () => {
        current = false;
      };
    }
    return undefined;
  }, [open, messageId, preloadedSources]);

  /** The only thing this window can put into a reply. Without it the window is for reading. */
  const canUseAiResponse = selectable && aiMode === 'ai-generated' && Boolean(aiResponse);

  const handleUseAnswer = async () => {
    // Its controls only render with a handler; this keeps the type honest.
    if (!onSelectAnswer) return;
    // If AI response is selected
    if (canUseAiResponse && aiResponse) {
      const textToUse =
        useTranslatedVersion && translatedAiResponse ? translatedAiResponse : aiResponse;
      // Save to message metadata for persistence
      try {
        const saved = await messageService.saveSuggestedAnswer(messageId, {
          answer: textToUse,
          similarity: aiConfidence,
          source: 'ai-generated',
          ...(textToUse !== aiResponse ? { computedAnswer: aiResponse } : {}),
        });
        // Refused: written for an earlier email — the agent confirms before it goes in the reply.
        if ((saved?.data as { saved?: boolean } | undefined)?.saved === false)
          return setAskStale(true);
      } catch (error) {
        logger.error('Failed to save suggested answer:', error);
      }
      onSelectAnswer(textToUse, 'ai-generated');
      onClose();
    }
  };

  const handleTranslateAiResponse = async () => {
    if (!aiResponse || !selectedLanguage) return;

    try {
      const { translated } = await translateText(aiResponse, selectedLanguage);
      const mark = offlineMarkOf(translated);
      // Never one of the versions that can be used as the reply.
      if (mark) return setToRead({ text: translated.content, mark });
      setTranslatedAiResponse(translated.content);
      setTranslatedLanguageName(
        languages?.find((lang) => lang.code === selectedLanguage)?.name ?? selectedLanguage
      );
      // Every translation leaves the original selected: the customer's language is what is sent
      // unless the agent chooses otherwise.
      setUseTranslatedVersion(false);
    } catch (error) {
      logger.error('Translation failed:', error);
      toast.error(
        isAiDraftsOffError(error)
          ? AI_DRAFTS_OFF_MESSAGE
          : (refusalText(error) ?? (error instanceof Error ? error.message : 'Translation failed'))
      );
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onClose}
      className="max-w-4xl max-h-[80vh] overflow-hidden flex flex-col"
    >
      <DialogContent className="max-w-4xl max-h-[80vh] overflow-hidden flex flex-col">
        <DialogHeader>
          <div>
            <DialogTitle className="flex gap-2 items-center">
              <Search className="w-5 h-5" />
              {preloadedTitle ?? 'AI Knowledge Search'}
            </DialogTitle>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Searching documentation, resolved tickets, and previous messages
            </p>
          </div>
          <DialogClose onClose={onClose} />
        </DialogHeader>

        <div className="overflow-y-auto flex-1">
          {/* No AI provider — the endpoint still returned similar matches, so be
              explicit that this is the fallback rather than an AI-generated reply. */}
          {!loading && aiConfigured === false && (
            <div className="flex gap-2 items-start p-3 mb-4 text-sm rounded-lg border border-warning-line bg-warning-muted text-warning">
              <Sparkles className="flex-shrink-0 mt-0.5 w-4 h-4" />
              <span>
                AI suggestions need a provider — showing similar messages instead. Connect an AI
                provider in Settings to get suggested replies.
              </span>
            </div>
          )}

          {/* Why there is no written answer. Distinct from the banner above: that one is an
              admin task (no provider), these are a content gap or our own failure — and
              conflating them is what made a starved token budget read as an empty KB. */}
          {!loading && aiConfigured !== false && noAnswerReason && (
            <div className="flex gap-2 items-start p-3 mb-4 text-sm rounded-lg border border-warning-line bg-warning-muted text-warning">
              <Sparkles className="flex-shrink-0 mt-0.5 w-4 h-4" />
              <span>
                {noAnswerReason === 'sources-unusable' && noAnswerNotCovered.length > 0
                  ? `The knowledge base doesn't answer: ${noAnswerNotCovered.join('; ')}. Write it yourself, or add the answer to the knowledge base.`
                  : (NO_ANSWER_COPY[noAnswerReason] ?? NO_ANSWER_COPY.default)}
              </span>
            </div>
          )}

          {/* Part of the knowledge search was skipped: what is shown may be missing information. */}
          {!loading && searchCut && (
            <div className="mb-4">
              <Alert variant="warning">{SEARCH_CUT_SHORT_COPY}</Alert>
            </div>
          )}

          {/* AI-Generated Response Section */}
          {!loading && aiMode === 'ai-generated' && aiResponse && (
            <div className="mb-4">
              <div
                className={`p-4 rounded-lg border-2 ${
                  canUseAiResponse
                    ? 'ring-2 border-primary bg-primary/10 ring-primary'
                    : 'border-dashed border-muted-foreground/30'
                }`}
              >
                <div className="flex justify-between items-start mb-3">
                  <div className="flex gap-2 items-center">
                    <Sparkles className="w-5 h-5 text-ai" />
                    <h3 className="font-display text-base font-semibold">AI-Generated Response</h3>
                  </div>
                  <DraftConfidence coverage={aiCoverage} knowledgeAnswer={aiKnowledgeAnswer} />
                </div>
                {aiCcCheck && <CcOnlyWarning check={aiCcCheck} className="mb-3 text-[11px]" />}
                <FileAbsenceWarning warn={aiFileAbsence} className="mb-3 text-[11px]" />
                {draftNotCovered.length > 0 && (
                  <p className="mb-3 text-[11px] text-warning" data-testid="ai-draft-not-covered">
                    {notCoveredLead(aiCoverage)}: {draftNotCovered.join('; ')}
                  </p>
                )}

                {/* Translation Controls */}
                <div className="flex gap-2 items-center mb-3">
                  <Select
                    value={selectedLanguage}
                    onChange={setSelectedLanguage}
                    options={
                      languages && languages.length > 0
                        ? languages.map((lang) => ({
                            value: lang.code,
                            label: lang.name,
                          }))
                        : [{ value: 'en', label: 'English' }]
                    }
                    size="sm"
                    aria-label="Translation language"
                    className="flex-1"
                    placeholder="Select language..."
                  />
                  <Button
                    onClick={(event) => {
                      event.stopPropagation();
                      void handleTranslateAiResponse();
                    }}
                    disabled={isTranslating || !selectedLanguage}
                    variant="outline"
                    size="sm"
                  >
                    {isTranslating ? (
                      <>
                        <Loader2 className="mr-2 w-4 h-4 animate-spin" />
                        Translating...
                      </>
                    ) : (
                      <>
                        <Languages className="mr-2 w-4 h-4" />
                        Translate
                      </>
                    )}
                  </Button>
                </div>

                {translatedAiResponse ? (
                  /* Two versions, both kept: the original is never replaced by a translation. */
                  <div
                    role={selectable ? 'radiogroup' : undefined}
                    aria-label={selectable ? 'Version to use' : undefined}
                    className="flex flex-col gap-3"
                  >
                    {(
                      [
                        { translated: false, label: 'Original', text: aiResponse },
                        {
                          translated: true,
                          label: `Translated to ${translatedLanguageName ?? ''}`,
                          text: translatedAiResponse,
                        },
                      ] as const
                    ).map((version) => {
                      const chosen =
                        canUseAiResponse && useTranslatedVersion === version.translated;
                      const choose = () => setUseTranslatedVersion(version.translated);
                      return (
                        <div
                          key={version.label}
                          {...(selectable
                            ? {
                                role: 'radio' as const,
                                'aria-checked': chosen,
                                'aria-label': `Use ${version.translated ? 'translated' : 'original'} response`,
                                tabIndex: 0,
                                // Inside the AI card: the card's own handler would only re-select the card.
                                onClick: (event: MouseEvent) => {
                                  event.stopPropagation();
                                  choose();
                                },
                                onKeyDown: (event: KeyboardEvent) => {
                                  if (event.key !== 'Enter' && event.key !== ' ') return;
                                  event.preventDefault();
                                  event.stopPropagation();
                                  choose();
                                },
                              }
                            : {})}
                          className={`p-3 rounded border-2 ${selectable ? 'cursor-pointer' : ''} ${
                            chosen
                              ? 'border-primary bg-primary/10'
                              : 'border-border bg-muted hover:border-primary/50'
                          }`}
                        >
                          <div className="flex justify-between items-center mb-2">
                            <p
                              className={`text-sm font-medium ${
                                version.translated ? 'text-primary' : 'text-muted-foreground'
                              }`}
                            >
                              {version.label}:
                            </p>
                            {selectable &&
                              (chosen ? (
                                <Badge variant="success" className="text-xs">
                                  <Check className="mr-1 w-3 h-3" />
                                  Will be used
                                </Badge>
                              ) : (
                                <Badge variant="secondary" className="text-xs">
                                  Click to use this version
                                </Badge>
                              ))}
                          </div>
                          <div className="overflow-y-auto max-h-[200px]">
                            <AnswerPreview
                              answer={version.text}
                              className={`text-sm leading-relaxed ${version.translated ? 'text-primary' : ''}`}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="p-3 bg-gradient-to-br rounded border from-primary/5 to-primary/10 border-primary/20">
                    <p className="mb-2 text-sm font-medium text-muted-foreground">
                      Suggested Answer:
                    </p>
                    <div className="overflow-y-auto max-h-[200px]">
                      <AnswerPreview answer={aiResponse} className="text-sm leading-relaxed" />
                    </div>
                  </div>
                )}

                {similarMessages.length > 0 && (
                  <div className="flex gap-2 items-center mt-3 text-xs text-muted-foreground">
                    <Sparkles className="w-3 h-3" />
                    <span>Synthesized from {similarMessages.length} sources (see below)</span>
                  </div>
                )}

                {canUseAiResponse && (
                  <div className="flex justify-center items-center mt-3">
                    <Badge variant="success" className="text-xs">
                      <Check className="mr-1 w-3 h-3" />
                      Selected
                    </Badge>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Search Results Section */}
          {!loading && aiMode === 'ai-generated' && similarMessages.length > 0 && (
            <div className="mb-2">
              <h4 className="font-display text-xs font-medium tracking-[0.09em] uppercase text-muted-foreground">
                {selectable ? 'Sources (for reference, not for sending):' : 'Sources:'}
              </h4>
            </div>
          )}

          {loading && (
            <div className="flex justify-center items-center py-12">
              <Spinner size={20} className="text-muted-foreground" />
            </div>
          )}

          {!loading && similarMessages.length === 0 && aiMode !== 'ai-generated' && (
            <div className="py-12 text-center rounded-lg border border-dashed">
              <Search className="mx-auto mb-3 w-12 h-12 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">No similar content found</p>
              <p className="mt-1 text-xs text-muted-foreground">
                No matching documentation, tickets, or messages found in the knowledge base
              </p>
            </div>
          )}

          {!loading && similarMessages.length > 0 && (
            <div className="space-y-4">
              {similarMessages.map((msg, index) => (
                <div
                  key={
                    msg.source === 'documentation'
                      ? `doc-${msg.documentationId}-${index}`
                      : `msg-${msg.messageId}-${index}`
                  }
                  className="p-4 rounded-lg border"
                >
                  {/* Header */}
                  <div className="flex justify-between items-start mb-3">
                    <div className="flex-1">
                      <div className="flex gap-2 items-center mb-1">
                        <h3 className="font-display flex gap-2 items-center text-sm font-semibold">
                          {msg.source === 'documentation' ? (
                            <>
                              <BookOpen className="w-4 h-4 text-muted-foreground" />
                              {msg.documentTitle ?? 'Documentation'}
                            </>
                          ) : (
                            <>
                              <MessageCircle className="w-4 h-4 text-success" />
                              {msg.subject ?? 'No Subject'}
                            </>
                          )}
                        </h3>
                        <Badge
                          variant={msg.source === 'documentation' ? 'default' : 'secondary'}
                          className="text-xs"
                        >
                          {msg.source === 'documentation' ? 'Doc' : `ID: ${msg.messageId}`}
                        </Badge>
                        {/* The backend widened past this conversation's department to find
                            anything at all — say so, because the answer may come from a
                            department this agent does not work in. */}
                        {msg.viaOrgWideFallback && (
                          <Badge
                            variant="warning"
                            className="text-xs"
                            title="No knowledge in this thread's team — found elsewhere in the workspace"
                          >
                            Other team
                          </Badge>
                        )}
                      </div>
                      <div className="flex gap-3 items-center text-xs text-muted-foreground">
                        {msg.source === 'message' && msg.sender && (
                          <span className="flex gap-1 items-center">
                            <User className="w-3 h-3" />
                            {senderLabel(msg.sender)}
                          </span>
                        )}
                        {msg.repliedAt && (
                          <span className="flex gap-1 items-center">
                            <Clock className="w-3 h-3" />
                            <span className="font-mono">{formatDate(new Date(msg.repliedAt))}</span>
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-col gap-1 items-end">
                      <div
                        className={`flex gap-1 items-center text-sm font-semibold ${getSimilarityColor(msg.similarity)}`}
                      >
                        <TrendingUp className="w-4 h-4" />
                        {Math.round(msg.similarity * 100)}%
                      </div>
                      <span className="text-xs text-muted-foreground">
                        {getSimilarityBadge(msg.similarity)}
                      </span>
                    </div>
                  </div>

                  {/* Original Text (Expandable for Documentation) */}
                  {msg.source === 'documentation' ? (
                    <div className="mb-3">
                      {msg.content && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={(event) => {
                            event.stopPropagation();
                            setExpandedQuotes((prev) => {
                              const nextSet = new Set(prev);
                              if (nextSet.has(index)) {
                                nextSet.delete(index);
                              } else {
                                nextSet.add(index);
                              }
                              return nextSet;
                            });
                          }}
                          className="gap-1 items-center p-0 h-auto text-xs text-muted-foreground hover:text-primary"
                        >
                          {expandedQuotes.has(index) ? (
                            <>
                              <ChevronUp className="w-3 h-3" />
                              Hide Original Text
                            </>
                          ) : (
                            <>
                              <ChevronDown className="w-3 h-3" />
                              Show Original Text
                            </>
                          )}
                        </Button>
                      )}
                      {msg.content && expandedQuotes.has(index) && (
                        <div className="p-3 mt-2 rounded border bg-muted/30 border-muted">
                          <div className="flex gap-1 items-center mb-2 text-xs font-medium text-muted-foreground">
                            <Quote className="w-3 h-3" />
                            Original Documentation Quotes:
                          </div>
                          <AnswerPreview
                            answer={msg.content}
                            className="text-sm italic text-muted-foreground"
                          />
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="p-3 mb-3 rounded bg-muted/30">
                      <p className="mb-1 text-xs font-medium text-muted-foreground">
                        Customer Request:
                      </p>
                      <div className="overflow-y-auto min-h-[48px] max-h-[120px]">
                        <AnswerPreview answer={msg.content} className="text-sm" />
                      </div>
                    </div>
                  )}

                  {/* Answer */}
                  <div
                    className={`p-3 rounded border ${
                      msg.source === 'documentation'
                        ? 'bg-primary-muted border-primary-line'
                        : 'bg-success-muted border-success-line'
                    }`}
                  >
                    <div className="flex justify-between items-center mb-2">
                      <p
                        className={`text-xs font-medium ${
                          msg.source === 'documentation' ? 'text-primary' : 'text-success'
                        }`}
                      >
                        {msg.source === 'documentation' ? 'From Documentation:' : 'Support Answer:'}
                      </p>

                      {/* Language Toggle */}
                      {msg.directReplyEnglish &&
                        msg.detectedLanguage &&
                        msg.detectedLanguage !== 'en' && (
                          <div className="flex gap-1">
                            <Button
                              size="sm"
                              variant={!showEnglish[index] ? 'primary' : 'secondary'}
                              onClick={(event) => {
                                event.stopPropagation();
                                setShowEnglish((prev) => ({ ...prev, [index]: false }));
                              }}
                              className="gap-1 items-center px-2 py-1 h-auto text-xs"
                            >
                              <Globe className="w-3 h-3" />
                              {msg.detectedLanguage.toUpperCase()}
                            </Button>
                            <Button
                              size="sm"
                              variant={showEnglish[index] ? 'primary' : 'secondary'}
                              onClick={(event) => {
                                event.stopPropagation();
                                setShowEnglish((prev) => ({ ...prev, [index]: true }));
                              }}
                              className="gap-1 items-center px-2 py-1 h-auto text-xs"
                            >
                              EN
                            </Button>
                          </div>
                        )}
                    </div>
                    <div className="overflow-y-auto min-h-[60px] max-h-[160px]">
                      <AnswerPreview
                        answer={
                          showEnglish[index] && msg.directReplyEnglish
                            ? msg.directReplyEnglish
                            : msg.directReply
                        }
                        className={`text-sm ${
                          msg.source === 'documentation' ? 'text-primary' : 'text-success'
                        }`}
                      />
                    </div>
                  </div>

                  {/* Reference/Citation */}
                  <div className="mt-2 text-xs text-muted-foreground">
                    {msg.source === 'documentation' ? (
                      <>
                        <div className="flex gap-2 items-center mb-1">
                          <FileText className="w-3 h-3" />
                          {msg.parentDocId ? (
                            <Link
                              to={documentationHref(msg.parentDocId, {
                                chunkIndex: msg.references?.[0]?.chunkIndex ?? msg.chunkIndex,
                              })}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="font-medium underline transition-colors hover:text-primary"
                              onClick={(event) => event.stopPropagation()}
                            >
                              {msg.documentTitle}
                            </Link>
                          ) : msg.documentationId ? (
                            <Link
                              to={`/knowledge-base?id=${msg.documentationId}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="font-medium underline transition-colors hover:text-primary"
                              onClick={(event) => event.stopPropagation()}
                            >
                              {msg.documentTitle}
                            </Link>
                          ) : (
                            <span className="font-medium">{msg.documentTitle}</span>
                          )}
                        </div>
                        {msg.references && msg.references.length > 0 ? (
                          <div className="ml-5 space-y-0.5">
                            {msg.references.map((ref) => {
                              const meta = ref.metadata as { page?: number } | null;
                              const sec =
                                ref.chunkIndex !== null && ref.chunkIndex !== undefined
                                  ? ref.chunkIndex + 1
                                  : '?';
                              return (
                                <div key={ref.chunkId}>
                                  • Section {sec}
                                  {meta?.page && ` (Page ${meta.page})`}
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          msg.chunkIndex !== null &&
                          msg.chunkIndex !== undefined && (
                            <div className="ml-5">
                              • Section {msg.chunkIndex + 1}
                              {msg.chunkMetadata?.page && ` (Page ${msg.chunkMetadata.page})`}
                            </div>
                          )
                        )}
                      </>
                    ) : (
                      msg.messageId && (
                        <Link
                          to={`/threads?id=${msg.messageId}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex gap-1 items-center transition-colors hover:text-primary"
                          onClick={(event) => event.stopPropagation()}
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span className="underline">View Original Message #{msg.messageId}</span>
                        </Link>
                      )
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {askStale && (
          <StaleAnswerConfirm
            onInsert={() => {
              // The version chosen NOW (the agent may switch to the translation meanwhile).
              const text =
                useTranslatedVersion && translatedAiResponse ? translatedAiResponse : aiResponse;
              if (text) onSelectAnswer?.(text, 'ai-generated');
              onClose();
            }}
            onCancel={() => setAskStale(false)}
          />
        )}
        <OfflineTranslationDialog shown={toRead} onClose={() => setToRead(null)} />
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {canUseAiResponse ? 'Cancel' : 'Close'}
          </Button>
          {canUseAiResponse && (
            <Button disabled={askStale} onClick={() => void handleUseAnswer()}>
              <Check className="mr-2 w-4 h-4" />
              {translatedAiResponse
                ? useTranslatedVersion
                  ? 'Use Translated Response'
                  : 'Use Original Response'
                : 'Use AI Response'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
