import { useEffect, useState } from 'react';
import { PenLine } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Toggle } from '@/components/ui/Toggle';
import { useRefetchPlatformSettings, useUpdatePlatformDrafts } from '@/hooks/usePlatformSettings';
import { toast } from '@/lib/toast';
import {
  AGENT_NOTE_FACTS_FIELDS,
  type AgentNoteFactsField,
  type AgentNoteFactsInput,
  type AgentNoteFactsSettings,
} from '@/services/agentNoteFacts.settings';
import {
  SIGNATURE_IMAGES_FIELDS,
  type SignatureImagesField,
  type SignatureImagesInput,
  type SignatureImagesSettings,
} from '@/services/signatureImages.settings';
import type {
  DocRerankSetting,
  DraftPipelineMode,
  DraftPipelineSetting,
  DraftSettings,
  PlatformDraftsInput,
} from '@/services/platformSettings.service';
import { NO_REPLY_CHECK_NOT_DEPLOYED, NoReplyCheckFields } from './NoReplyCheckFields';
import { ShortTextLanguageSwitch } from './ShortTextLanguageSwitch';
import { SourceBadge } from './SourceBadge';
import { useReseededTexts } from './useReseededTexts';

export const AI_DRAFTS_NOT_DEPLOYED =
  'This server does not have this setting yet — it arrives with the next backend release.';
export const DRAFT_PIPELINE_NOT_DEPLOYED =
  'The draft pipeline switch arrives with the next backend release.';
export const DOC_RERANK_NOT_DEPLOYED =
  'The documentation re-ranking switch arrives with the next backend release.';
export const AGENT_NOTE_FACTS_NOT_DEPLOYED =
  'The fact-check thresholds arrive with the next backend release.';

/** Each threshold of the fact check, in the words an operator decides by. */
export const AGENT_NOTE_FACTS_LABELS: Record<AgentNoteFactsField, { label: string; help: string }> =
  {
    minDigits: {
      label: 'Digits that make a fact',
      help: 'A number with at least this many digits must stay in the reply. Lower checks shorter numbers and redrafts more often.',
    },
    minJoinedLength: {
      label: 'Length to accept re-spacing',
      help: 'A fact at least this long still counts when the reply writes it with spaces (AB 1234 5678 XY). Lower accepts more, including accidental matches.',
    },
    maxRequiredFactsChars: {
      label: 'Left-out list size (characters)',
      help: 'How long the list of left-out facts given to the redraft may be.',
    },
  };

export const SIGNATURE_IMAGES_NOT_DEPLOYED =
  'The signature image limits arrive with the next backend release.';

/** Each limit of the signature-image rule, in the words an operator decides by. */
export const SIGNATURE_IMAGES_LABELS: Record<
  SignatureImagesField,
  { label: string; help: string }
> = {
  repeatConversations: {
    label: 'Same image on this many conversations',
    help: 'The same file on this many conversations of a workspace is a signature, not something the customer sent. Lower hides more images.',
  },
  minInlinePerMail: {
    label: 'Inline images that make a signature',
    help: 'With fewer inline images in one mail only a repeat counts. With this many or more, a small image is a signature.',
  },
  maxLogoBytes: {
    label: 'Largest logo (bytes)',
    help: 'A smaller inline image in such a mail is a logo. Must not be larger than the next limit.',
  },
  maxSignatureBytes: {
    label: 'Largest Outlook-named signature image (bytes)',
    help: 'A smaller Outlook-named inline image is a signature. A larger one (a pasted screenshot) counts only by repeat.',
  },
};

/** What each pipeline is, in the words an operator decides by. */
export const DRAFT_PIPELINE_LABELS: Record<DraftPipelineMode, string> = {
  single: 'Single pass: one draft over the top knowledge-base entries (default)',
  legacy: 'Legacy: a draft per knowledge-base entry, then a synthesis (slower)',
};
const PIPELINE_NAMES: Record<DraftPipelineMode, string> = {
  single: 'single-pass',
  legacy: 'legacy',
};

/**
 * `ai.draft_pipeline` (release audit C-F1): which pipeline writes an agent's AI draft. Shows the mode
 * in effect and where it comes from; a change is asked to be confirmed, then saved on its own
 * (PUT /settings/drafts `{ draftPipeline }`) — it changes every workspace's drafts within a minute.
 */
const DraftPipelineSwitch = ({
  pipeline,
  saving,
  onSwitch,
}: {
  pipeline: DraftPipelineSetting;
  saving: boolean;
  onSwitch: (mode: DraftPipelineMode) => void;
}) => {
  const [pending, setPending] = useState<DraftPipelineMode | null>(null);
  return (
    <div className="pt-3 space-y-1 border-t border-border">
      <Select
        label="Draft pipeline"
        value={pipeline.value}
        disabled={saving}
        options={pipeline.options.map((mode) => ({
          value: mode,
          label: DRAFT_PIPELINE_LABELS[mode],
        }))}
        onChange={(value) => {
          const mode = pipeline.options.find((option) => option === value);
          if (mode && mode !== pipeline.value) setPending(mode);
        }}
      />
      <SourceBadge source={pipeline.source} envLabel="Server setting" />
      <p className="text-xs text-muted-foreground">
        In effect: {PIPELINE_NAMES[pipeline.value]}
        {pipeline.source === 'db' ? ', switched here' : ', the built-in default'}. Writes the drafts
        agents get (compose, the suggested answer, the ticket update); auto-reply never uses it.
      </p>
      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(open) => {
          if (!open) setPending(null);
        }}
        onConfirm={() => {
          if (pending) onSwitch(pending);
          setPending(null);
        }}
        variant="warning"
        confirmText="Switch"
        title="Switch the draft pipeline?"
        description={
          pending
            ? `Every workspace's AI drafts will be written by the ${PIPELINE_NAMES[pending]} pipeline, on each server within a minute. Auto-reply is not affected.`
            : ''
        }
      />
    </div>
  );
};

/**
 * `ai.doc_rerank`: the step that reads the documentation sections a search found and keeps the ones
 * that answer the question (one small model call per search). On by default. Turning it off is
 * confirmed first, then saved on its own (PUT /settings/drafts `{ docRerank }`) — every workspace's
 * drafts and automatic replies change within a minute.
 */
const DocRerankSwitch = ({
  rerank,
  saving,
  onSwitch,
}: {
  rerank: DocRerankSetting;
  saving: boolean;
  onSwitch: (enabled: boolean) => void;
}) => {
  const [pending, setPending] = useState<boolean | null>(null);
  return (
    <div className="pt-3 space-y-1 border-t border-border">
      <Toggle
        checked={rerank.value}
        disabled={saving}
        ariaLabel="Re-rank documentation sections"
        label={
          rerank.value
            ? 'Re-rank documentation sections: on'
            : 'Re-rank documentation sections: off'
        }
        onChange={(next) => setPending(next)}
      />
      <SourceBadge source={rerank.source} envLabel="Server setting" />
      <p className="text-xs text-muted-foreground" id="doc-rerank-help">
        One small model call per documentation search picks the sections that answer the question,
        for agent drafts and automatic replies. Off: drafts use the search's own top sections, as
        before, and the dialog no longer says when none answers.
      </p>
      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(open) => {
          if (!open) setPending(null);
        }}
        onConfirm={() => {
          if (pending !== null) onSwitch(pending);
          setPending(null);
        }}
        variant="warning"
        confirmText={pending ? 'Turn on' : 'Turn off'}
        title={pending ? 'Turn documentation re-ranking on?' : 'Turn documentation re-ranking off?'}
        description={
          pending
            ? "Every workspace's drafts and automatic replies will again be written from the sections the re-ranking step picks, on each server within a minute."
            : "Every workspace's drafts and automatic replies will be written from the search's own top sections, on each server within a minute."
        }
      />
    </div>
  );
};

/**
 * `ai.agent_note_facts` (2026-11-11): when an agent presses AI draft with text in the editor, the
 * reply must keep its numbers and links, and a draft that drops one is asked for once more. Three
 * whole-number thresholds, saved on their own (PUT /settings/drafts `{ agentNoteFacts }`, only the
 * fields that changed; the server merges them over the saved ones).
 */
const AgentNoteFactsFields = ({
  facts,
  saving,
  onSave,
}: {
  facts: AgentNoteFactsSettings;
  saving: boolean;
  onSave: (changed: AgentNoteFactsInput) => Promise<unknown>;
}) => {
  // Re-seed ONLY the fields the operator has not edited (useReseededTexts): an edit typed while
  // another field was saving must survive the refetch.
  const { texts, setTexts, isSame } = useReseededTexts<AgentNoteFactsField>(savedTexts(facts), {
    numeric: AGENT_NOTE_FACTS_FIELDS,
  });

  // Only a field the operator changed is checked and sent: a saved value outside bounds the server
  // narrowed later must not block saving the other two.
  const errors: Partial<Record<AgentNoteFactsField, string>> = {};
  const changed: AgentNoteFactsInput = {};
  for (const field of AGENT_NOTE_FACTS_FIELDS) {
    // The one "unchanged" rule (useReseededTexts.isSame): "03" is 3.
    if (isSame(field, texts[field], String(facts[field].value))) continue;
    const { min, max } = facts[field];
    const value = asNumber(texts[field]);
    if (value === null || !Number.isInteger(value) || value < min || value > max) {
      errors[field] = `Enter a whole number from ${min} to ${max}.`;
    } else {
      changed[field] = value;
    }
  }
  const hasError = Object.keys(errors).length > 0;
  const nothingChanged = Object.keys(changed).length === 0;

  return (
    <div className="pt-3 space-y-3 border-t border-border">
      <p className="text-sm text-muted-foreground">
        Fact check: when an agent presses AI draft with text in the editor, the reply must keep its
        numbers and links. A draft that drops one is written once more, told what it left out.
      </p>
      <div className="grid gap-3 sm:grid-cols-3">
        {AGENT_NOTE_FACTS_FIELDS.map((field) => (
          <div key={field} className="space-y-1">
            <Input
              type="number"
              min={facts[field].min}
              max={facts[field].max}
              step={1}
              label={AGENT_NOTE_FACTS_LABELS[field].label}
              value={texts[field]}
              error={errors[field]}
              onChange={(event) =>
                setTexts((current) => ({ ...current, [field]: event.target.value }))
              }
            />
            <p className="text-xs text-muted-foreground">{AGENT_NOTE_FACTS_LABELS[field].help}</p>
            <SourceBadge source={facts[field].source} envLabel="Server setting" />
          </div>
        ))}
      </div>
      <Button
        disabled={saving || nothingChanged || hasError}
        // The shared mutation already reports a failed save: the rejection only must not go unhandled.
        onClick={() => void onSave(changed).catch(() => undefined)}
      >
        Save fact check
      </Button>
    </div>
  );
};

const savedTexts = (facts: AgentNoteFactsSettings): Record<AgentNoteFactsField, string> =>
  Object.fromEntries(
    AGENT_NOTE_FACTS_FIELDS.map((field) => [field, String(facts[field].value)])
  ) as Record<AgentNoteFactsField, string>;

const asNumber = (text: string): number | null => {
  const value = Number(text);
  return text.trim() !== '' && Number.isFinite(value) ? value : null;
};

/**
 * `ai.signature_images`: what counts as a signature image (a logo or banner in a mail footer), so
 * the AI does not read it as something the customer sent. Four whole-number limits, saved on their
 * own (PUT /settings/drafts `{ signatureImages }`, only the fields that changed).
 */
const SignatureImagesFields = ({
  limits,
  saving,
  onSave,
}: {
  limits: SignatureImagesSettings;
  saving: boolean;
  onSave: (changed: SignatureImagesInput) => Promise<unknown>;
}) => {
  const { texts, setTexts, isSame } = useReseededTexts<SignatureImagesField>(
    signatureTexts(limits),
    { numeric: SIGNATURE_IMAGES_FIELDS }
  );
  const errors: Partial<Record<SignatureImagesField, string>> = {};
  const changed: SignatureImagesInput = {};
  for (const field of SIGNATURE_IMAGES_FIELDS) {
    if (isSame(field, texts[field], String(limits[field].value))) continue;
    const { min, max } = limits[field];
    const value = asNumber(texts[field]);
    if (value === null || !Number.isInteger(value) || value < min || value > max) {
      errors[field] = `Enter a whole number from ${min} to ${max}.`;
    } else {
      changed[field] = value;
    }
  }
  // The server refuses a logo cap above the signature cap: say it here, from what would be saved.
  const logo = changed.maxLogoBytes ?? limits.maxLogoBytes.value;
  const signature = changed.maxSignatureBytes ?? limits.maxSignatureBytes.value;
  if (!errors.maxLogoBytes && !errors.maxSignatureBytes && logo > signature) {
    errors.maxLogoBytes = 'The logo limit must be not larger than the signature limit.';
  }
  const hasError = Object.keys(errors).length > 0;
  const nothingChanged = Object.keys(changed).length === 0;

  return (
    <div className="pt-3 space-y-3 border-t border-border">
      <p className="text-sm text-muted-foreground">
        Signature images: which inline images in a mail are a logo or banner in the footer. They are
        not shown to the AI as something the customer sent.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        {SIGNATURE_IMAGES_FIELDS.map((field) => (
          <div key={field} className="space-y-1">
            <Input
              type="number"
              min={limits[field].min}
              max={limits[field].max}
              step={1}
              label={SIGNATURE_IMAGES_LABELS[field].label}
              value={texts[field]}
              error={errors[field]}
              onChange={(event) =>
                setTexts((current) => ({ ...current, [field]: event.target.value }))
              }
            />
            <p className="text-xs text-muted-foreground">{SIGNATURE_IMAGES_LABELS[field].help}</p>
            <SourceBadge source={limits[field].source} envLabel="Server setting" />
          </div>
        ))}
      </div>
      <Button
        disabled={saving || nothingChanged || hasError}
        onClick={() => void onSave(changed).catch(() => undefined)}
      >
        Save signature images
      </Button>
    </div>
  );
};

const signatureTexts = (limits: SignatureImagesSettings): Record<SignatureImagesField, string> =>
  Object.fromEntries(
    SIGNATURE_IMAGES_FIELDS.map((field) => [field, String(limits[field].value)])
  ) as Record<SignatureImagesField, string>;

const TITLE = 'AI drafts';

/**
 * Platform Defaults → AI drafts (2026-10-21): how similar one knowledge-base entry must be before a
 * suggested answer is written from it alone (`ai.kb_only_draft_min_similarity`), and how long
 * drafting may take before it is given up (`ai.suggestion_pipeline_timeout_ms`, shown in seconds).
 * Saved with a PARTIAL PUT /settings/drafts (only the fields that changed). The server is the
 * authority on bounds; the card only stops what it can see is wrong. Below them, the draft pipeline
 * switch (`ai.draft_pipeline`), confirmed and saved on its own.
 */
export const AiDraftsCard = ({ drafts }: { drafts: DraftSettings | undefined }) => {
  const save = useUpdatePlatformDrafts();
  const refetchSettings = useRefetchPlatformSettings();
  const savedSimilarity = drafts?.kbOnlyDraftMinSimilarity.value;
  const savedTimeoutMs = drafts?.suggestionPipelineTimeoutMs.value;
  const [similarityText, setSimilarityText] = useState(String(savedSimilarity ?? ''));
  const [secondsText, setSecondsText] = useState(
    savedTimeoutMs === undefined ? '' : String(savedTimeoutMs / 1000)
  );
  // Re-seed when the saved values arrive or change (the query refetches after a save).
  useEffect(() => {
    setSimilarityText(String(savedSimilarity ?? ''));
    setSecondsText(savedTimeoutMs === undefined ? '' : String(savedTimeoutMs / 1000));
  }, [savedSimilarity, savedTimeoutMs]);

  if (!drafts) {
    return (
      <Card data-config-card={TITLE}>
        <CardHeader>
          <CardTitle className="flex gap-2 items-center text-xl">
            <PenLine className="w-5 h-5" />
            {TITLE}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">{AI_DRAFTS_NOT_DEPLOYED}</p>
        </CardContent>
      </Card>
    );
  }

  const { kbOnlyDraftMinSimilarity: similarityField, suggestionPipelineTimeoutMs: timeoutField } =
    drafts;
  const similarity = asNumber(similarityText);
  const similarityError =
    similarity === null || similarity < similarityField.min || similarity > similarityField.max
      ? `Enter a number from ${similarityField.min} to ${similarityField.max}.`
      : undefined;
  const seconds = asNumber(secondsText);
  const timeoutMs = seconds === null ? null : Math.round(seconds * 1000);
  const minSeconds = timeoutField.min / 1000;
  const maxSeconds = timeoutField.max / 1000;
  const timeoutError =
    timeoutMs === null || timeoutMs < timeoutField.min || timeoutMs > timeoutField.max
      ? `Enter a number of seconds from ${minSeconds} to ${maxSeconds}.`
      : undefined;

  const changed: PlatformDraftsInput = {};
  if (similarity !== null && similarity !== similarityField.value) {
    changed.kbOnlyDraftMinSimilarity = similarity;
  }
  if (timeoutMs !== null && timeoutMs !== timeoutField.value) {
    changed.suggestionPipelineTimeoutMs = timeoutMs;
  }
  const nothingChanged = Object.keys(changed).length === 0;

  return (
    <Card data-config-card={TITLE}>
      <CardHeader>
        <CardTitle className="flex gap-2 items-center text-xl">
          <PenLine className="w-5 h-5" />
          {TITLE}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          When the only match for a message is one knowledge-base entry, a draft is written from it
          only if it is at least this similar (0.7 is the bar to show it as a source). Drafting is
          given up after the time limit, and the agent sees the sources instead.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Input
              type="number"
              min={similarityField.min}
              max={similarityField.max}
              step={0.01}
              label="Similarity to draft from one KB entry"
              value={similarityText}
              error={similarityError}
              onChange={(event) => setSimilarityText(event.target.value)}
            />
            <SourceBadge source={similarityField.source} envLabel="Server setting" />
          </div>
          <div className="space-y-1">
            <Input
              type="number"
              min={minSeconds}
              max={maxSeconds}
              step={1}
              label="Drafting time limit (seconds)"
              value={secondsText}
              error={timeoutError}
              onChange={(event) => setSecondsText(event.target.value)}
            />
            <SourceBadge source={timeoutField.source} envLabel="Server setting" />
          </div>
        </div>
        <Button
          disabled={
            save.isPending ||
            nothingChanged ||
            similarityError !== undefined ||
            timeoutError !== undefined
          }
          onClick={() => save.mutate(changed)}
        >
          Save
        </Button>
        {drafts.draftPipeline ? (
          <DraftPipelineSwitch
            pipeline={drafts.draftPipeline}
            saving={save.isPending}
            onSwitch={(mode) => save.mutate({ draftPipeline: mode })}
          />
        ) : (
          <p className="pt-3 text-sm border-t text-muted-foreground border-border">
            {DRAFT_PIPELINE_NOT_DEPLOYED}
          </p>
        )}
        {drafts.docRerank ? (
          <DocRerankSwitch
            rerank={drafts.docRerank}
            saving={save.isPending}
            onSwitch={(enabled) => save.mutate({ docRerank: enabled })}
          />
        ) : (
          <p className="pt-3 text-sm border-t text-muted-foreground border-border">
            {DOC_RERANK_NOT_DEPLOYED}
          </p>
        )}
        {/* A backend without the switch shows nothing: short lines are taken for English there. */}
        {drafts.shortTextLanguage ? (
          <ShortTextLanguageSwitch
            setting={drafts.shortTextLanguage}
            saving={save.isPending}
            onSwitch={(enabled) => save.mutate({ shortTextLanguage: enabled })}
          />
        ) : null}
        {drafts.agentNoteFacts ? (
          <AgentNoteFactsFields
            facts={drafts.agentNoteFacts}
            saving={save.isPending}
            onSave={(changed) =>
              // A promise per save, as for "No reply needed" (the shared mutate callbacks reach only
              // the latest call); the shared mutation reports failures. Changes every workspace.
              save
                .mutateAsync({ agentNoteFacts: changed })
                .then(() => toast.success('Fact check saved. Applies within a minute.'))
            }
          />
        ) : (
          <p className="pt-3 text-sm border-t text-muted-foreground border-border">
            {AGENT_NOTE_FACTS_NOT_DEPLOYED}
          </p>
        )}
        {drafts.signatureImages ? (
          <SignatureImagesFields
            limits={drafts.signatureImages}
            saving={save.isPending}
            onSave={(changed) =>
              save
                .mutateAsync({ signatureImages: changed })
                .then(() => toast.success('Signature images saved. Applies within a minute.'))
            }
          />
        ) : (
          <p className="pt-3 text-sm border-t text-muted-foreground border-border">
            {SIGNATURE_IMAGES_NOT_DEPLOYED}
          </p>
        )}
        {drafts.noReplyCheck ? (
          <NoReplyCheckFields
            check={drafts.noReplyCheck}
            saving={save.isPending}
            onRefetch={refetchSettings}
            onSave={(changed) =>
              // A promise per save (not the shared mutate callbacks, which only the latest call
              // gets): the fields tie a reset to its own save. The shared mutation reports errors.
              save
                .mutateAsync({ noReplyCheck: changed })
                .then(() => toast.success('"No reply needed" saved. Applies within a minute.'))
            }
          />
        ) : (
          <p className="pt-3 text-sm border-t text-muted-foreground border-border">
            {NO_REPLY_CHECK_NOT_DEPLOYED}
          </p>
        )}
      </CardContent>
    </Card>
  );
};
