import { useCallback, useEffect, useId, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Select } from '@/components/ui/Select';
import { Textarea } from '@/components/ui/Textarea';
import { Toggle } from '@/components/ui/Toggle';
import { getApiErrorMessage, getErrorStatus } from '@/lib/errorMessages';
import { logger } from '@/lib/logger';
import {
  BOT_TEXT_MAX_LENGTH,
  botTextsService,
  type BotText,
  type BotTextKey,
  type BotTextSource,
} from '@/services/botTexts.service';

const LANGUAGE_OPTIONS = [
  { value: 'en', label: 'English' },
  { value: 'ru', label: 'Russian' },
  { value: 'uk', label: 'Ukrainian' },
  { value: 'de', label: 'German' },
  { value: 'es', label: 'Spanish' },
  { value: 'fr', label: 'French' },
  { value: 'zh', label: 'Chinese' },
  { value: 'it', label: 'Italian' },
  { value: 'pt', label: 'Portuguese' },
  { value: 'pl', label: 'Polish' },
  { value: 'tr', label: 'Turkish' },
  { value: 'ja', label: 'Japanese' },
  { value: 'nl', label: 'Dutch' },
  { value: 'cs', label: 'Czech' },
  { value: 'lv', label: 'Latvian' },
  { value: 'et', label: 'Estonian' },
  { value: 'lt', label: 'Lithuanian' },
  { value: 'ar', label: 'Arabic' },
  { value: 'ko', label: 'Korean' },
];

/**
 * The languages the page offers: only those the backend returned texts for. A backend that does
 * not know a language has no built-in text for it and refuses to save one.
 */
export const offeredLanguages = (texts: readonly BotText[]) => {
  const returned = new Set(texts.map((row) => row.language));
  return LANGUAGE_OPTIONS.filter((option) => returned.has(option.value));
};

const CARDS: { key: BotTextKey; label: string; help: string }[] = [
  {
    key: 'out_of_scope_decline',
    label: 'Out-of-scope decline',
    help: 'Sent when the customer asks something this workspace does not cover.',
  },
  {
    key: 'escalation_offer',
    label: 'Hand-over offer',
    help: 'Offers to pass the chat to a person.',
  },
  { key: 'no_answer', label: 'No answer', help: 'Sent when the bot finds no answer.' },
  {
    key: 'low_confidence',
    label: 'Low confidence',
    help: 'Sent when the bot is not sure enough to answer.',
  },
];

const HAS_ANGLE = /[<>]/;

const FAILED = 'Could not save. Try again.';

type Loaded = { offerEnabled: boolean; declineInUse: boolean; texts: BotText[] };

const DECLINE_NOT_IN_USE =
  'Not in use yet: out-of-scope chats still get a written reply until this is switched on for your workspace.';
const OFFER_HELP_ID = 'bot-texts-offer-help';

const textProblem = (text: string): string | null => {
  const trimmed = text.trim();
  if (!trimmed) return 'Write a text, or use the built-in one.';
  if (trimmed.length > BOT_TEXT_MAX_LENGTH) return `At most ${BOT_TEXT_MAX_LENGTH} characters.`;
  if (HAS_ANGLE.test(trimmed)) return 'Plain text only: remove any < or > characters.';
  return null;
};

const TextCard = ({
  label,
  help,
  entry,
  draft: draftOverride,
  onDraft,
  children,
  onSave,
  onReset,
}: {
  label: string;
  help: string;
  entry: BotText | undefined;
  /** The unsaved draft kept by the section (per key and language); undefined = no edit. */
  draft: string | undefined;
  onDraft: (text: string) => void;
  children?: React.ReactNode;
  onSave: (text: string) => Promise<string | null>;
  onReset: () => Promise<string | null>;
}) => {
  const current = entry?.text ?? '';
  const draft = draftOverride ?? current;
  const unsaved = draft.trim() !== current.trim();
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const problem = textProblem(draft);
  const problemId = useId();
  const errorId = useId();
  const shownProblem = draft.trim() !== '' ? problem : null;
  const describedBy = [shownProblem && problemId, error && errorId].filter(Boolean).join(' ');
  const run = async (action: () => Promise<string | null>) => {
    setWorking(true);
    setError(await action());
    setWorking(false);
  };

  return (
    <Card>
      <div role="group" aria-label={label}>
        <CardHeader>
          <CardTitle className="flex gap-2 items-center text-base">
            <span>{label}</span>
            {entry && (
              <Badge variant={entry.source === 'workspace' ? 'default' : 'secondary'}>
                {entry.source === 'workspace' ? 'Your text' : 'Built-in'}
              </Badge>
            )}
            {unsaved && (
              <span className="text-xs font-normal text-muted-foreground">Unsaved changes</span>
            )}
          </CardTitle>
          <p className="text-sm text-muted-foreground">{help}</p>
        </CardHeader>
        <CardContent className="space-y-3">
          {children}
          <Textarea
            aria-label={`${label} text`}
            rows={3}
            value={draft}
            disabled={working}
            aria-invalid={shownProblem ? true : undefined}
            aria-describedby={describedBy || undefined}
            onChange={(ev) => onDraft(ev.target.value)}
          />
          {shownProblem && (
            <p id={problemId} className="text-sm text-destructive">
              {shownProblem}
            </p>
          )}
          {error && (
            <div id={errorId}>
              <Alert variant="danger">{error}</Alert>
            </div>
          )}
          <div className="flex gap-2">
            <Button
              size="sm"
              disabled={working || problem !== null || draft.trim() === current.trim()}
              onClick={() => void run(() => onSave(draft.trim()))}
            >
              Save
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={working || entry?.source !== 'workspace'}
              onClick={() => void run(onReset)}
            >
              Use built-in
            </Button>
          </div>
        </CardContent>
      </div>
    </Card>
  );
};

/**
 * Settings → AI → Bot texts: the four fixed texts the chat says on its own, per language.
 * Every write is followed by a fresh GET, so the cards show what the chat will actually say.
 */
export const BotTextsSection = () => {
  const [state, setState] = useState<'loading' | 'ready' | 'forbidden' | 'error'>('loading');
  const [data, setData] = useState<Loaded>({ offerEnabled: false, declineInUse: false, texts: [] });
  const [language, setLanguage] = useState('en');
  /** Unsaved drafts by "key:language", so switching the language never drops them. */
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const clearDraft = (id: string) =>
    setDrafts((prev) => {
      const { [id]: _gone, ...rest } = prev;
      return rest;
    });
  /** A save went through: show its text until the refetch replaces the data (or fails). */
  const showSaved = (key: BotTextKey, language: string, text: string, source: BotTextSource) =>
    setData((prev) => ({
      ...prev,
      texts: prev.texts.map((row) =>
        row.key === key && row.language === language ? { ...row, text, source } : row
      ),
    }));
  const [offerBusy, setOfferBusy] = useState(false);
  const [offerError, setOfferError] = useState<string | null>(null);

  const [refreshFailed, setRefreshFailed] = useState(false);

  /** `refresh`: after a write. A failed refresh keeps the cards (and their drafts) as they are. */
  const load = useCallback(async (refresh = false) => {
    try {
      setData(await botTextsService.get());
      setState('ready');
      setRefreshFailed(false);
    } catch (err) {
      if (refresh) {
        logger.error('Bot texts refresh failed', err);
        setRefreshFailed(true);
      } else if (getErrorStatus(err) === 403) setState('forbidden');
      else {
        logger.error('Bot texts load failed', err);
        setState('error');
      }
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  /** Runs a write, refetches, and returns the message to show on failure (null = done). */
  const write = async (action: () => Promise<void>): Promise<string | null> => {
    try {
      await action();
    } catch (err) {
      logger.error('Bot texts write failed', err);
      return getApiErrorMessage(err) ?? FAILED;
    }
    await load(true);
    return null;
  };

  if (state === 'loading')
    return <p className="text-sm text-muted-foreground">Loading bot texts…</p>;
  if (state === 'forbidden') {
    return (
      <Alert variant="info">
        You do not have permission to change the bot texts. They are read-only for you.
      </Alert>
    );
  }
  if (state === 'error') return <Alert variant="danger">Could not load the bot texts.</Alert>;

  return (
    <div className="space-y-4" data-testid="bot-texts">
      <div>
        <h3 className="text-lg font-semibold">Bot texts</h3>
        <p className="text-sm text-muted-foreground">
          What the chat says on its own. Edit a text per language, or use the built-in one.
        </p>
      </div>
      <div className="max-w-xs">
        <Select
          label="Language"
          options={offeredLanguages(data.texts)}
          value={language}
          onChange={setLanguage}
        />
      </div>
      {refreshFailed && (
        <Alert variant="warning">
          Saved, but the texts could not be refreshed. Reload the page to see the current state.
        </Alert>
      )}
      {CARDS.map(({ key, label, help }) => {
        const entry = data.texts.find((row) => row.key === key && row.language === language);
        return (
          <TextCard
            key={`${key}:${language}`}
            label={label}
            help={help}
            entry={entry}
            draft={drafts[`${key}:${language}`]}
            onDraft={(text) => setDrafts((prev) => ({ ...prev, [`${key}:${language}`]: text }))}
            // A saved text goes into the cards at once and the draft is dropped, so even when the
            // refetch fails the card shows what was just saved with no "Unsaved changes" mark.
            onSave={async (text) => {
              const failure = await write(async () => {
                const source = await botTextsService.save(key, language, text);
                showSaved(key, language, text, source);
              });
              if (failure === null) clearDraft(`${key}:${language}`);
              return failure;
            }}
            onReset={async () => {
              const failure = await write(() => botTextsService.reset(key, language));
              if (failure === null) clearDraft(`${key}:${language}`);
              return failure;
            }}
          >
            {key === 'out_of_scope_decline' && !data.declineInUse && (
              <Alert variant="info">{DECLINE_NOT_IN_USE}</Alert>
            )}
            {key === 'escalation_offer' && (
              <div className="space-y-2">
                <Toggle
                  checked={data.offerEnabled}
                  disabled={offerBusy}
                  label={data.offerEnabled ? 'On' : 'Off'}
                  ariaLabel="Offer a hand-over after an answer"
                  ariaDescribedBy={OFFER_HELP_ID}
                  onChange={(next) => {
                    setOfferBusy(true);
                    setOfferError(null);
                    void write(() => botTextsService.setOfferEnabled(next)).then((message) => {
                      setOfferError(message);
                      setOfferBusy(false);
                    });
                  }}
                />
                <p id={OFFER_HELP_ID} className="text-sm text-muted-foreground">
                  Applies to the whole workspace and to the offer after an answer. The reply to an
                  out-of-scope question always offers a hand-over.
                </p>
                {offerError && <Alert variant="danger">{offerError}</Alert>}
              </div>
            )}
          </TextCard>
        );
      })}
    </div>
  );
};
