import { useState } from 'react';
import { Languages, Loader2, X } from 'lucide-react';
import { useTranslation, useSupportedLanguages } from '@/hooks/useTranslation';
import { useAiConfigured } from '@/hooks/useAiConfigured';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { Tooltip } from '@/components/ui/Tooltip';
import { toast } from '@/lib/toast';
import { isAiDraftsOffError, AI_DRAFTS_OFF_MESSAGE } from '@/lib/errorMessages';
import { logger } from '@/lib/logger';
import { offlineMarkOf, type OfflineMark } from '@/lib/offlineTranslation';
import {
  OfflineTranslationDialog,
  type OfflineTranslationShown,
} from '@/components/shared/OfflineTranslationDialog';
import { useAiRefusalText } from '@/features/subscription/shell';
import { useIsWorkspaceAdmin } from '@/hooks/useIsWorkspaceAdmin';

type TranslateButtonProps = {
  messageId?: number;
  ticketId?: number;
  /** Free text with no stored id — an AI draft. Used when neither id is given. */
  text?: string;
  /**
   * Free text read at the moment a language is picked — for a source that changes without a
   * re-render (an editor's content). Takes precedence over `text`.
   */
  getText?: () => string;
  /** `language` is the code the agent picked, for callers that label the result. */
  onTranslated: (
    content: string,
    subject?: string,
    language?: string,
    offline?: OfflineMark
  ) => void;
  /**
   * The result is only read, never put in a reply or editor, and the host shows the mark: it gets
   * an offline translation too. Without it (the safe default) one is shown in a dialog instead and
   * `onTranslated` is not called.
   */
  readOnly?: boolean;
  onCleared?: () => void;
  /**
   * Offer "Show original" after a translation (default). Off where the translation REPLACED
   * editable text: the agent may have edited it since, and the editor's own Undo is the way back.
   */
  clearable?: boolean;
  buttonClassName?: string;
  spinnerClassName?: string;
  clearClassName?: string;
  /** Text after the icon, for a labelled toolbar button. Icon only when omitted. */
  label?: string;
  /** Hover hint (a design-system tooltip) in place of the browser's own "Translate" title. */
  tooltip?: string;
  /** Held shut by the host (e.g. while an AI draft is replacing the text). */
  disabled?: boolean;
};

export const TranslateButton = ({
  messageId,
  ticketId,
  text,
  getText,
  onTranslated,
  onCleared,
  clearable = true,
  buttonClassName,
  spinnerClassName,
  clearClassName,
  label,
  tooltip,
  disabled = false,
  readOnly = false,
}: TranslateButtonProps) => {
  const [selectedLanguage, setSelectedLanguage] = useState('');
  const [hasTranslation, setHasTranslation] = useState(false);
  const [toRead, setToRead] = useState<OfflineTranslationShown | null>(null);

  const { translateMessage, translateTicket, translateText, isTranslating } = useTranslation();
  const { languages, fetchLanguages } = useSupportedLanguages();
  const { aiConfigured } = useAiConfigured();
  const refusalText = useAiRefusalText();
  const isWorkspaceAdmin = useIsWorkspaceAdmin();

  // The panel closes itself on a pick (single select).
  const handleSelect = async (language: string) => {
    setSelectedLanguage(language);
    try {
      let content = '';
      let subject: string | undefined;
      let mark: OfflineMark | undefined;
      if (messageId) {
        const { translated } = await translateMessage(messageId, language);
        ({ content, subject } = translated);
        mark = offlineMarkOf(translated);
      } else if (ticketId) {
        const { translated } = await translateTicket(ticketId, language);
        content = translated.description ?? '';
        subject = translated.title;
        mark = offlineMarkOf(translated);
      } else if (getText || text !== undefined) {
        const source = getText?.() ?? text ?? '';
        // An empty editor: nothing to translate, and the endpoint would 400.
        if (!source.trim()) {
          setSelectedLanguage('');
          return;
        }
        const { translated } = await translateText(source, language);
        content = translated.content;
        mark = offlineMarkOf(translated);
      }
      // The small translator can get a meaning wrong: never into text that may be sent.
      if (mark && !readOnly) {
        setToRead({ text: content, mark });
        setSelectedLanguage('');
        return;
      }
      if (mark) onTranslated(content, subject, language, mark);
      else onTranslated(content, subject, language);
      // Replaced in place: there is no "translated state" to show or clear, and the picker must
      // allow the same language again after the agent edits the text.
      if (clearable) setHasTranslation(true);
      else setSelectedLanguage('');
    } catch (err) {
      logger.error('Translation error:', err);
      // useTranslation tracks `error`, but its state is stale in this synchronous
      // catch and the api-client masks 5xx text — so surface from the raw error.
      if (isAiDraftsOffError(err)) {
        toast.error(AI_DRAFTS_OFF_MESSAGE);
      } else if (refusalText(err) !== undefined) {
        // No provider, or an AI refusal (402 with a code): agents never read the server's buying
        // sentence, nor "connect a provider in Settings".
        toast.error(refusalText(err) ?? '');
      } else {
        toast.error(err instanceof Error ? err.message : 'Translation failed');
      }
    }
  };

  const handleClear = () => {
    setSelectedLanguage('');
    setHasTranslation(false);
    onCleared?.();
  };

  const languageOptions =
    languages.length > 0
      ? languages.map((lang) => ({ value: lang.code, label: lang.name }))
      : [{ value: 'en', label: 'English' }];

  // No AI: an agent cannot connect a provider, so a greyed control pointing at Settings is a dead
  // end for them — it is not shown (audit B3). Admins keep it, with the reason.
  if (!aiConfigured && !isWorkspaceAdmin) return null;

  return (
    <div className="flex items-center gap-1">
      {/*
        One translation at a time: with the dropdown re-openable mid-flight, a second language
        could be fired while the first was pending, and whichever request RESOLVED last won — not
        whichever the agent clicked last. `disabled` keeps it shut while one is in flight.
      */}
      <Select
        variant="popover"
        align="end"
        aria-label="Language"
        options={languageOptions}
        value={selectedLanguage}
        onChange={(language) => void handleSelect(language)}
        disabled={disabled || !aiConfigured || isTranslating}
        trigger={({ open, toggle }) => (
          <Tooltip
            content={
              aiConfigured
                ? open
                  ? ''
                  : (tooltip ?? '')
                : 'AI translation needs a provider — configure one in Settings.'
            }
            size="sm"
          >
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => {
                if (!open) void fetchLanguages();
                toggle();
              }}
              disabled={disabled || !aiConfigured || isTranslating}
              title={
                tooltip ? undefined : aiConfigured ? 'Translate' : 'AI translation needs a provider'
              }
              aria-label="Translate"
              className={`${
                buttonClassName ??
                `inline-flex items-center justify-center w-5 h-5 rounded transition-colors ${
                  open || hasTranslation
                    ? 'text-primary'
                    : 'text-muted-foreground/40 hover:text-muted-foreground'
                }`
              } ${!aiConfigured ? 'opacity-40 cursor-not-allowed' : ''}`}
            >
              <Languages className="w-3 h-3" />
              {label}
            </Button>
          </Tooltip>
        )}
      />
      {isTranslating && (
        <Loader2
          className={`w-3 h-3 animate-spin flex-shrink-0 ${spinnerClassName ?? 'text-muted-foreground'}`}
        />
      )}
      {hasTranslation && !isTranslating && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={handleClear}
          title="Show original"
          aria-label="Show original"
          className={
            clearClassName ??
            'inline-flex items-center justify-center w-4 h-4 rounded text-muted-foreground/60 hover:text-muted-foreground transition-colors flex-shrink-0'
          }
        >
          <X className="w-2.5 h-2.5" />
        </Button>
      )}
      <OfflineTranslationDialog shown={toRead} onClose={() => setToRead(null)} />
    </div>
  );
};
