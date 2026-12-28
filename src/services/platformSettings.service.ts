/* eslint-disable max-lines -- one normaliser per platform section; the search time limit put it over. */
import { apiClient } from '@/lib/api-client';
import {
  normalizeEmbeddingThreads,
  type EmbeddingThreadsInput,
  type EmbeddingThreadsSettings,
} from './embeddingThreads';
import { normalizePresence } from './presenceSettings';
import {
  normalizeSearchDeadline,
  type PlatformSearchDeadlineInput,
  type SearchDeadlineSettings,
} from './searchDeadlineSettings';
import type { PlatformPresenceInput, PresenceSettingsView } from './presenceSettings';
import { getErrorStatus } from '@/lib/errorMessages';
import {
  normalizeBedrockDiscovery,
  type BedrockDiscovery,
} from '@/services/bedrockDiscovery.service';
import type { AIModel, AIProvider } from '@/types/aiProviders';
import {
  ALL_SECRET_KEYS,
  type PlatformSecretKey,
  type SecretSaveResult,
  type SecretStatus,
} from './platformSecrets';
import {
  normalizeRoutingBlock,
  type AiTeamChoiceSettings,
  type PlatformRoutingInput,
  type RoutingSettings,
  type SkillPatternCaps,
} from '@/services/routingSettings';

/**
 * Platform Defaults console service (Epic #2). Global-admin only — calls hit
 * `/api/admin/platform/settings*`; under platform scope the api-client suppresses
 * the org-context header (D-ADM-1). The BE resolves every value DB → env → const
 * and returns each field with its `source`; secrets are status-only (never values).
 */

export type {
  PlatformSecretKey,
  SecretSaveResult,
  SecretSource,
  SecretStatus,
  SecretVerification,
} from './platformSecrets';
import type { BoundedField, FieldSource, ResolvedField } from './resolvedField';
import { isRecord } from '@/lib/isRecord';
import { readBounded } from './boundedFieldRead';
import { readAgentNoteFacts } from './agentNoteFacts.settings';
import { readDraftToggles, type DraftToggles, type DraftTogglesIn } from './docRerank.settings';
import type { AgentNoteFactsInput, AgentNoteFactsSettings } from './agentNoteFacts.settings';
import { readNoReplyCheck } from './noReplyCheck.settings';
import type { NoReplyCheckInput, NoReplyCheckSettings } from './noReplyCheck.settings';
import { AI_QUEUE_RATE_KEYS } from './aiQueueRateKeys';

// FieldSource and ResolvedField live in `./resolvedField` (modularity task F2): routingSettings
// uses them and this file imports routingSettings. Re-exported for existing importers.
export type { BoundedField, FieldSource, ResolvedField };
/** Storage fields resolve through the same three layers as the AI fields. */
export type StorageFieldSource = FieldSource;
export type ResolvedStorageField<T> = ResolvedField<T>;
export type PlatformSettings = {
  ai: {
    provider: ResolvedField<AIProvider>;
    defaultModel: ResolvedField<string>;
    strongModel: ResolvedField<string>;
    visionModel: ResolvedField<string>;
    defaultCostPer1k: ResolvedField<number>;
    strongCostPer1k: ResolvedField<number>;
    visionCostPer1k: ResolvedField<number>;
    /**
     * Split operator rates, USD per 1M tokens (input = prompt, output = completion). Present only
     * when the backend sends them; an older backend does not, and `splitCostsSupported` is then
     * false/absent so the card keeps the blended per-1k rates.
     */
    defaultInputPer1M?: ResolvedField<number>;
    defaultOutputPer1M?: ResolvedField<number>;
    strongInputPer1M?: ResolvedField<number>;
    strongOutputPer1M?: ResolvedField<number>;
    visionInputPer1M?: ResolvedField<number>;
    visionOutputPer1M?: ResolvedField<number>;
    /** True only when the backend sent all six split-rate fields. */
    splitCostsSupported?: boolean;
    baseUrl: ResolvedField<string>;
    organization: ResolvedField<string>;
    bedrockRegion: ResolvedField<string>;
    bedrockRoleArn: ResolvedField<string>;
    bedrockExternalId: ResolvedField<string>;
    bedrockUseInstanceProfile: ResolvedField<boolean>;
    bedrockInferenceProfileArn: ResolvedField<string>;
    /** The secret slot the selected provider authenticates with (null = none). */
    keySlot: PlatformSecretKey | null;
    /** True when the provider's endpoint is admin-settable (custom / ollama). */
    baseUrlEditable: boolean;
    /** Status of `keySlot`, or null for providers that need no API key. */
    apiKey: SecretStatus | null;
    bedrockAccessKeyId: SecretStatus;
    bedrockSecretAccessKey: SecretStatus;
  };
  storage: {
    /** What the console should PRE-SELECT — not necessarily what serves uploads. */
    driver: ResolvedStorageField<'local' | 's3'>;
    /** Where files actually go right now. */
    effectiveDriver: 'local' | 's3';
    /** True when the environment alone already provides a usable S3 target. */
    envS3Configured: boolean;
    endpoint: ResolvedStorageField<string>;
    region: ResolvedStorageField<string>;
    bucket: ResolvedStorageField<string>;
    prefix: ResolvedStorageField<string>;
    forcePathStyle: ResolvedStorageField<boolean>;
    roleArn: ResolvedStorageField<string>;
    externalId: ResolvedStorageField<string>;
    accessKeyId: SecretStatus;
    secretAccessKey: SecretStatus;
  };
  /** Every platform secret's status, so a key can be staged before switching provider. */
  secrets: Record<PlatformSecretKey, SecretStatus>;
  /**
   * BYODB §3.4: how long a workspace with no active plan may stay on the managed database. Two layers only
   * (console / built-in default). Absent on a backend that predates Phase 2.
   */
  database?: {
    freeSharedRetentionDays: ResolvedField<number>;
    /**
     * The longest one database statement may run for a user request, in ms (Postgres
     * `statement_timeout`, API processes only); 0 = no limit. Absent on an older backend — the
     * console then does not offer it.
     */
    apiStatementTimeoutMs?: number;
  };
  /**
   * GPT-5 / o-series reasoning effort per AI feature + the reasoning headroom. Absent on a
   * backend that predates the setting (the frontend can reach `main` first), and absent when
   * the block arrives in a shape this build does not understand — the card then says the
   * setting is not available rather than guessing.
   */
  reasoning?: PlatformReasoning;
  /**
   * Knowledge-base capture settings (`kb.capture_ai_question`, 2026-10-07). Absent on a backend
   * that predates the setting — the card then says it arrives with the next backend release.
   */
  kb?: { captureAiQuestion: ResolvedField<boolean> };
  /**
   * Custom API lookup health thresholds (`custom_api.health`, 2026-10-14). Absent on a backend
   * that predates the setting — the card then says it arrives with the next backend release.
   */
  customApi?: {
    health: { noMatchStreak: ResolvedField<number>; okWindowDays: ResolvedField<number> };
  };
  /** When a Confluence sync holds a removal: share (percent) of a source's pages, within hours. */
  confluenceRemovalHold?: {
    sharePercent: ResolvedField<number>;
    windowHours: ResolvedField<number>;
    minPages: number;
  };
  /**
   * The seven routing-proposal settings (`routing.*`, 2026-10-14). Absent on a backend that
   * predates them — the card then says it arrives with the next backend release.
   */
  routing?: RoutingSettings;
  /** Skill routing pattern caps (2026-11-09) from the `routing` block; absent on an older BE. */
  skillPatternCaps?: SkillPatternCaps;
  /** The AI team choice switch and confidence (2026-11-30) from the `routing` block; absent on an older BE. */
  aiTeamChoice?: AiTeamChoiceSettings;
  /**
   * Mail-import limits (`ingestion.*`, 2026-10-18): how long one import run may hold its mailbox
   * and the per-minute rate of the attachment and KB-message queues. Each field is present only
   * when this backend reports it (an older one has the budget but not the rates, an oldest none);
   * the card shows what is there and says so about the rest.
   */
  ingestion?: IngestionSettings;
  /**
   * Threads of the local embedding child per process role (`ai.embeddings`, under `ingestion` in
   * the response, 2026-10-28). Absent on an older backend.
   */
  embeddingThreads?: EmbeddingThreadsSettings;
  /**
   * Fair order between workspaces (`queue.fairness`, under `ingestion` in the response,
   * 2026-11-07). Absent on an older backend.
   */
  fairOrder?: FairOrderSetting;
  /** Thread presence tunables (`presence`, under `ingestion` in the response). Absent on an older backend. */
  presence?: PresenceSettingsView;
  /**
   * Hourly AI call limit of managed workspaces and the share kept for live mail
   * (`analysisHourly`, 2026-10-19). Absent on a backend that predates it — the card then says so.
   */
  analysisHourly?: AnalysisHourlySettings;
  /** Thread search request time limit (`searchRequestDeadline`). Absent on an older backend. */
  searchRequestDeadline?: SearchDeadlineSettings;
  /**
   * Suggested-answer drafting (`drafts`, 2026-10-21): the similarity one KB entry needs before a
   * draft is written from it alone, and how long drafting may take. Absent on a backend that
   * predates it — the card then says so.
   */
  drafts?: DraftSettings;
};

/** Which pipeline writes an agent's AI draft (`ai.draft_pipeline`, BE 2026-10-23). */
export const DRAFT_PIPELINE_MODES = ['single', 'legacy'] as const;
export type DraftPipelineMode = (typeof DRAFT_PIPELINE_MODES)[number];
export type { DocRerankSetting, ShortTextLanguageSetting } from './docRerank.settings';
/** GET `drafts.draftPipeline` — the mode in effect, where it comes from, and the modes offered. */
export type DraftPipelineSetting = {
  value: DraftPipelineMode;
  /** `db` = switched in the console, `default` = never set (the server's built-in `single`). */
  source: FieldSource;
  options: DraftPipelineMode[];
};
/** GET `drafts` — each {value, source, min, max}; the similarity is a fraction, the timeout in ms. */
export type DraftSettings = DraftToggles & {
  kbOnlyDraftMinSimilarity: BoundedField;
  suggestionPipelineTimeoutMs: BoundedField;
  /** Absent on a backend that predates the switch — the card then says so. */
  draftPipeline?: DraftPipelineSetting;
  /** The guided-draft fact check's thresholds (`ai.agent_note_facts`); absent on an older backend. */
  agentNoteFacts?: AgentNoteFactsSettings;
  /** "No reply needed" limits and wording (`ai.no_reply_check`); absent on an older backend. */
  noReplyCheck?: NoReplyCheckSettings;
};
/** PUT /settings/drafts — a non-empty subset; only the fields sent are saved. */
export type PlatformDraftsInput = DraftTogglesIn & {
  kbOnlyDraftMinSimilarity?: number;
  suggestionPipelineTimeoutMs?: number;
  draftPipeline?: DraftPipelineMode;
  /** Any non-empty subset; the server merges it over the saved thresholds. */
  agentNoteFacts?: AgentNoteFactsInput;
  /** Any non-empty subset; the server merges it over the saved row. */
  noReplyCheck?: NoReplyCheckInput;
};

export type AnalysisHourlySettings = {
  callsPerHour: BoundedField;
  /** `saved`: present only when the stored value was clamped to fit — the value the console saved. */
  liveReserveCallsPerHour: BoundedField & { saved?: number };
  /** limit − reserve, as the server computes it (the card recomputes it from its inputs). */
  kbCallsPerHour?: number;
};
/** PUT /settings/analysis-hourly — a non-empty subset; the server refuses reserve ≥ limit. */
export type PlatformAnalysisHourlyInput = {
  callsPerHour?: number;
  liveReserveCallsPerHour?: number;
};

/** Every ingestion field the backend may report, each with its bounds; see INGESTION_FIELDS. */
export type IngestionSettings = Partial<Record<(typeof INGESTION_FIELDS)[number], BoundedField>>;
/** Fair order between workspaces on/off (`queue.fairness.fairOrder`, 2026-11-07). */
export type FairOrderSetting = { value: boolean; source: FieldSource };
/** PUT /settings/ingestion — a PARTIAL body: only the fields sent are saved (at least one). */
export type PlatformIngestionInput = Partial<Record<keyof IngestionSettings, number>> &
  EmbeddingThreadsInput & { fairOrder?: boolean; presence?: PlatformPresenceInput };

/** PUT /settings/custom-api — both thresholds, whole numbers ≥ 1 (the whole value is replaced). */
export type PlatformCustomApiInput = { noMatchStreak: number; okWindowDays: number };

/** PATCH /settings/kb — whether captured questions are rewritten with AI (default on). */
export type PlatformKbInput = { captureAiQuestion: boolean };

/**
 * What PATCH /settings/reasoning accepts, and what `stored` echoes back. Efforts and feature
 * names are plain strings on purpose: the vocabulary comes from the server's `options`, so a
 * feature added on the backend shows up here without a frontend release.
 */
export type ReasoningInput = {
  defaultEffort?: string;
  effortByFeature?: Record<string, string>;
  headroomTokens?: number;
};

export type PlatformReasoning = {
  stored: ReasoningInput;
  effective: {
    /** null ⇒ no reasoning_effort is sent; the model uses its own default. */
    defaultEffort: string | null;
    effortByFeature: Record<string, string>;
    /**
     * The level a feature sends when nothing is set here FOR IT — it wins over the default level
     * (backend order: per-feature > built-in > default). Empty from a server that predates it.
     */
    builtInEffortByFeature: Record<string, string>;
    headroomTokens: { value: number; source: 'db' | 'default' };
  };
  options: {
    efforts: string[];
    features: string[];
    headroomTokens: { min: number; max: number; default: number };
  };
  /**
   * The parts of the stored row this server could not use. `stored` above is only the USABLE
   * part, so a save (which starts from it) drops the ignored entries and writes the adjusted
   * values as they are used. Each is [] when the backend does not report it.
   */
  /** Feature keys this server does not know. */
  ignoredFeatures: string[];
  /** Dotted paths whose saved value is not valid here, e.g. `effortByFeature.translation`. */
  ignoredFields: string[];
  /** Values the server moved into range before using them (headroom 0 ⇒ 1000). */
  adjustedFields: ReasoningAdjustment[];
};

export type ReasoningAdjustment = { field: string; stored: number | null; used: number | null };

/** Either or both: the retention window, the request statement timeout (0 = none, else 5,000–600,000 ms). */
export type PlatformDatabaseInput = { retentionDays?: number; apiStatementTimeoutMs?: number };

const wholeMs = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : undefined;

/**
 * The request statement timeout in ms, else undefined (absent, or a shape this build does not know).
 * The backend sends it like its other console settings — `{ value, source, min, max, appliesTo }`
 * (describeApiStatementTimeout) — and a bare number is tolerated too. Reading only the bare number
 * hid the card on staging: the field was always "a shape this build does not know".
 */
export const normaliseStatementTimeoutMs = (raw: unknown): number | undefined =>
  wholeMs(raw) ??
  (raw && typeof raw === 'object' ? wholeMs((raw as { value?: unknown }).value) : undefined);

export type ManagedAiInput = {
  provider?: AIProvider;
  defaultModel?: string;
  strongModel?: string;
  visionModel?: string;
  defaultCostPer1k?: number;
  strongCostPer1k?: number;
  visionCostPer1k?: number;
  defaultInputPer1M?: number;
  defaultOutputPer1M?: number;
  strongInputPer1M?: number;
  strongOutputPer1M?: number;
  visionInputPer1M?: number;
  visionOutputPer1M?: number;
  baseUrl?: string;
  organization?: string;
  bedrockRegion?: string;
  bedrockRoleArn?: string;
  bedrockExternalId?: string;
  bedrockUseInstanceProfile?: boolean;
  bedrockInferenceProfileArn?: string;
};

export type DefaultStorageInput = {
  driver?: 'local' | 's3';
  endpoint?: string;
  region?: string;
  bucket?: string;
  prefix?: string;
  forcePathStyle?: boolean;
  roleArn?: string;
  externalId?: string;
};

export type StorageTestResult = { ok: boolean; latencyMs: number; error?: string };

/**
 * The payload as an OLDER backend may still return it. The frontend ships from
 * `main` independently of the backend release, so between the two deploys this
 * console talks to a backend that predates the multi-provider AI fields, the
 * per-slot `secrets` map, and the storage `effectiveDriver`/`envS3Configured`/
 * AssumeRole fields. Reading `.value` off any of those undefined objects threw
 * and white-screened the whole page, so the response is normalized here — one
 * place, before any component sees it.
 */
type RawPlatformSettings = {
  ai: Partial<PlatformSettings['ai']> & Pick<PlatformSettings['ai'], 'defaultModel'>;
  storage: Partial<PlatformSettings['storage']> & Pick<PlatformSettings['storage'], 'driver'>;
  secrets?: Partial<Record<PlatformSecretKey, SecretStatus>>;
  database?: { freeSharedRetentionDays?: ResolvedField<number>; apiStatementTimeoutMs?: unknown };
  reasoning?: unknown;
  kb?: unknown;
  customApi?: unknown;
  confluenceRemovalHold?: unknown;
  routing?: unknown;
  ingestion?: unknown;
  analysisHourly?: unknown;
  drafts?: unknown;
  searchRequestDeadline?: unknown;
};

const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');
const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);
/** Keep only string → string entries; anything else in a map is dropped, not rendered. */
const stringMap = (value: unknown): Record<string, string> =>
  isRecord(value)
    ? Object.fromEntries(
        Object.entries(value).filter(
          (entry): entry is [string, string] => typeof entry[1] === 'string'
        )
      )
    : {};

/**
 * The `reasoning` block, or undefined when it is absent or not in the shape this build reads.
 *
 * ⛔ Undefined, never a made-up default. An older backend has no such setting at all, and a card
 * offering levels to a server that would 404 the save is worse than one saying "not available".
 * `options` is the part the card cannot work without (it lists the efforts, the features and the
 * headroom bounds), so its absence or a malformed copy means "not available" too.
 */
export const normalizeReasoning = (raw: unknown): PlatformReasoning | undefined => {
  if (!isRecord(raw) || !isRecord(raw.options)) return undefined;
  const { efforts, features, headroomTokens: bounds } = raw.options;
  if (!isStringArray(efforts) || efforts.length === 0 || !isStringArray(features)) {
    return undefined;
  }
  if (
    !isRecord(bounds) ||
    !isFiniteNumber(bounds.min) ||
    !isFiniteNumber(bounds.max) ||
    !isFiniteNumber(bounds.default)
  ) {
    return undefined;
  }
  const storedRaw = isRecord(raw.stored) ? raw.stored : {};
  const stored: ReasoningInput = {};
  if (typeof storedRaw.defaultEffort === 'string') stored.defaultEffort = storedRaw.defaultEffort;
  const storedByFeature = stringMap(storedRaw.effortByFeature);
  if (Object.keys(storedByFeature).length > 0) stored.effortByFeature = storedByFeature;
  if (isFiniteNumber(storedRaw.headroomTokens)) stored.headroomTokens = storedRaw.headroomTokens;

  const effectiveRaw = isRecord(raw.effective) ? raw.effective : {};
  const headroomRaw = isRecord(effectiveRaw.headroomTokens) ? effectiveRaw.headroomTokens : {};
  return {
    stored,
    effective: {
      defaultEffort:
        typeof effectiveRaw.defaultEffort === 'string' ? effectiveRaw.defaultEffort : null,
      effortByFeature: stringMap(effectiveRaw.effortByFeature),
      builtInEffortByFeature: stringMap(effectiveRaw.builtInEffortByFeature),
      // Derived from `stored` when the effective copy is missing, the same rule the server uses:
      // a stored number is the value, otherwise the built-in default.
      headroomTokens: isFiniteNumber(headroomRaw.value)
        ? {
            value: headroomRaw.value,
            source: headroomRaw.source === 'db' ? 'db' : 'default',
          }
        : stored.headroomTokens !== undefined
          ? { value: stored.headroomTokens, source: 'db' }
          : { value: bounds.default, source: 'default' },
    },
    options: {
      efforts,
      features,
      headroomTokens: { min: bounds.min, max: bounds.max, default: bounds.default },
    },
    ignoredFeatures: isStringArray(raw.ignoredFeatures) ? raw.ignoredFeatures : [],
    ignoredFields: isStringArray(raw.ignoredFields) ? raw.ignoredFields : [],
    adjustedFields: Array.isArray(raw.adjustedFields)
      ? raw.adjustedFields.filter(isRecord).flatMap((entry) =>
          typeof entry.field === 'string'
            ? [
                {
                  field: entry.field,
                  stored: isFiniteNumber(entry.stored) ? entry.stored : null,
                  used: isFiniteNumber(entry.used) ? entry.used : null,
                },
              ]
            : []
        )
      : [],
  };
};

const FIELD_SOURCES: readonly FieldSource[] = ['db', 'env', 'default'];

/**
 * The KB block, only when it carries a boolean `captureAiQuestion` with a known source — any
 * other shape is treated as "this backend does not have the setting", never guessed at.
 */
export const normalizeKb = (raw: unknown): PlatformSettings['kb'] => {
  if (!isRecord(raw) || !isRecord(raw.captureAiQuestion)) return undefined;
  const { value, source } = raw.captureAiQuestion;
  if (typeof value !== 'boolean') return undefined;
  return {
    captureAiQuestion: {
      value,
      source: FIELD_SOURCES.includes(source as FieldSource) ? (source as FieldSource) : 'default',
    },
  };
};

const readCount = (raw: unknown): ResolvedField<number> | undefined => {
  if (!isRecord(raw) || typeof raw.value !== 'number' || !Number.isInteger(raw.value)) {
    return undefined;
  }
  const source = raw.source as FieldSource;
  return { value: raw.value, source: FIELD_SOURCES.includes(source) ? source : 'default' };
};

/**
 * The custom API block, only when both thresholds are whole numbers — any other shape is "this
 * backend does not have the setting", never guessed at.
 */
export const normalizeCustomApi = (raw: unknown): PlatformSettings['customApi'] => {
  if (!isRecord(raw) || !isRecord(raw.health)) return undefined;
  const noMatchStreak = readCount(raw.health.noMatchStreak);
  const okWindowDays = readCount(raw.health.okWindowDays);
  return noMatchStreak && okWindowDays ? { health: { noMatchStreak, okWindowDays } } : undefined;
};

export const normalizeConfluenceRemovalHold = (
  raw: unknown
): PlatformSettings['confluenceRemovalHold'] => {
  if (!isRecord(raw) || typeof raw.minPages !== 'number') return undefined;
  const sharePercent = readCount(raw.sharePercent);
  const windowHours = readCount(raw.windowHours);
  return sharePercent && windowHours
    ? { sharePercent, windowHours, minPages: raw.minPages }
    : undefined;
};

export const INGESTION_FIELDS = [
  'importRunBudgetMinutes',
  'attachmentsPerMinute',
  'kbMessagesPerMinute',
  /** `queue.ai_rates`: the AI queues' rates and parallel jobs (see aiQueueRateKeys.ts). */
  ...AI_QUEUE_RATE_KEYS,
  /** Queue size (work units) at which new-mail checks pause — must stay >= importPauseAtUnits. */
  'livePollCeilingUnits',
  /** Queue size at which imports stop adding work. */
  'importPauseAtUnits',
  /** Queue size below which paused imports resume — must stay < importPauseAtUnits. */
  'importResumeAtUnits',
  /** Seconds between two emails of one ticket reply (`tickets.reply_send_gap`, 2026-10-19). */
  'ticketReplyGapSeconds',
  /** Minutes a new unassigned mail waits for its AI priority (`notifications.priority_wait`, 1-60). */
  'notificationPriorityWaitMinutes',
  /** Hours: no automatic reply is sent to a message older than this (`autoreply.max_message_age`, 1-720). */
  'autoReplyMaxMessageAgeHours',
  /** Hours a Telegram chat must be quiet before the bot wakes on a chat it handed to a person (`telegram.bot_renew_quiet`, 1-720); each Telegram connection may override it. */
  'telegramBotRenewQuietHours',
  /** Messages that may wait in one Telegram chat before its next ones are saved for a person with no bot answer (`telegram.turn_limits`, 2-100); each Telegram connection may override it. */
  'telegramFloodWaitingLimit',
  /** Seconds a started bot turn may run before it stops holding the bot's intake; the turn goes on (`telegram.turn_limits`, 60-600); each Telegram connection may override it. */
  'telegramTurnHangSeconds',
  /** Seconds a Telegram bot reply waits for its English rendering, used to check it against its sources; past it the reply counts as unchecked; 1-30. */
  'telegramEnglishRenderingBudgetSeconds',
  /** Seconds a bot answer to the same first question is reused while the answer speed-up is on (`answer_flow.cache_ttl`, 60-86400). */
  'answerFlowCacheTtlSeconds',
  /** Failed attachment downloads retried per mailbox check; 0 = off. */
  'attachmentRefetchPerRun',
  /** Gmail quota units spent per minute, steady state (Google's limit is 15,000). */
  'pacedUnitsPerMinute',
  /** Gmail quota units that may be spent at once; paced + burst must stay below 15,000. */
  'burstUnits',
  /** Seconds Gmail calls wait after Google refuses one. */
  'cooldownSeconds',
  /** Parallel Gmail fetches while importing. */
  'bulkFetchMax',
  /** Parallel Gmail fetches while checking for new mail. */
  'pollFetchMax',
  /** Mailboxes (Gmail and IMAP) the scheduled check reads at the same time (`ingestion.gmail`, 1-10). */
  'pollMailboxesAtOnce',
  /** Workspaces the SLA monitor and the stuck-reply check go through at once (`maintenance.background`, 1-4). */
  'backgroundWorkspacesAtOnce',
  /** Minutes between full bell re-checks (`maintenance.background`, 5-120) and full job checks (`maintenance.backstop_window`, 15-360). */
  'bellFullPassMinutes',
  'backstopWindowMinutes',
] as const;

/**
 * The ingestion block: every field that is a whole number with whole-number bounds is kept, any
 * other is left out; undefined when none is left ("this backend does not have the setting").
 */
export const normalizeIngestion = (raw: unknown): IngestionSettings | undefined => {
  if (!isRecord(raw)) return undefined;
  const kept: IngestionSettings = {};
  for (const key of INGESTION_FIELDS) {
    const bounded = readBounded(raw[key]);
    if (bounded) kept[key] = bounded;
  }
  return Object.keys(kept).length > 0 ? kept : undefined;
};

/** `ingestion.fairOrder` as `{ value: boolean, source }`, or undefined on an older backend. */
export const normalizeFairOrder = (raw: unknown): FairOrderSetting | undefined => {
  if (!isRecord(raw) || typeof raw.value !== 'boolean') return undefined;
  const source = FIELD_SOURCES.find((known) => known === raw.source);
  return { value: raw.value, source: source ?? 'default' };
};

/** Both fields as whole numbers with whole bounds, or undefined ("this backend lacks it"). */
export const normalizeAnalysisHourly = (raw: unknown): AnalysisHourlySettings | undefined => {
  if (!isRecord(raw)) return undefined;
  const callsPerHour = readBounded(raw.callsPerHour);
  const reserve = readBounded(raw.liveReserveCallsPerHour);
  if (!callsPerHour || !reserve) return undefined;
  const saved = isRecord(raw.liveReserveCallsPerHour)
    ? raw.liveReserveCallsPerHour.saved
    : undefined;
  return {
    callsPerHour,
    liveReserveCallsPerHour: {
      ...reserve,
      ...(typeof saved === 'number' && Number.isInteger(saved) ? { saved } : {}),
    },
    ...(typeof raw.kbCallsPerHour === 'number' ? { kbCallsPerHour: raw.kbCallsPerHour } : {}),
  };
};

/** A bounded field whose value and bounds may be fractions (the similarity bar). */
const readBoundedNumber = (raw: unknown): BoundedField | undefined => {
  if (!isRecord(raw)) return undefined;
  const { value, min, max, source } = raw;
  const finite = (num: unknown): num is number => typeof num === 'number' && Number.isFinite(num);
  if (!finite(value) || !finite(min) || !finite(max)) return undefined;
  return {
    value,
    source: FIELD_SOURCES.includes(source as FieldSource) ? (source as FieldSource) : 'default',
    min,
    max,
  };
};

const isDraftPipelineMode = (value: unknown): value is DraftPipelineMode =>
  DRAFT_PIPELINE_MODES.includes(value as DraftPipelineMode);

/**
 * `drafts.draftPipeline` when the backend sends a mode this build knows, else undefined (an older
 * backend, or a mode added later — the card then offers no switch rather than a wrong one). Only
 * known modes are offered; an empty list falls back to every known mode.
 */
const readDraftPipeline = (raw: unknown): DraftPipelineSetting | undefined => {
  if (!isRecord(raw) || !isDraftPipelineMode(raw.value)) return undefined;
  const offered = Array.isArray(raw.options) ? raw.options.filter(isDraftPipelineMode) : [];
  return {
    value: raw.value,
    source: FIELD_SOURCES.includes(raw.source as FieldSource)
      ? (raw.source as FieldSource)
      : 'default',
    options: offered.length > 0 ? offered : [...DRAFT_PIPELINE_MODES],
  };
};

/**
 * Both numbers with numeric bounds (the timeout whole), or undefined ("this backend lacks it");
 * the pipeline switch when the backend has it.
 */
export const normalizeDrafts = (raw: unknown): DraftSettings | undefined => {
  if (!isRecord(raw)) return undefined;
  const kbOnlyDraftMinSimilarity = readBoundedNumber(raw.kbOnlyDraftMinSimilarity);
  const suggestionPipelineTimeoutMs = readBounded(raw.suggestionPipelineTimeoutMs);
  const draftPipeline = readDraftPipeline(raw.draftPipeline);
  const agentNoteFacts = readAgentNoteFacts(raw.agentNoteFacts);
  const noReplyCheck = readNoReplyCheck(raw.noReplyCheck);
  return kbOnlyDraftMinSimilarity && suggestionPipelineTimeoutMs
    ? {
        kbOnlyDraftMinSimilarity,
        suggestionPipelineTimeoutMs,
        ...(draftPipeline ? { draftPipeline } : {}),
        ...readDraftToggles(raw),
        ...(agentNoteFacts ? { agentNoteFacts } : {}),
        ...(noReplyCheck ? { noReplyCheck } : {}),
      }
    : undefined;
};

const UNSET_SECRET: SecretStatus = { configured: false, source: 'none', last4: null };

const field = <T>(raw: ResolvedField<T> | undefined): ResolvedField<T> =>
  raw ?? { value: null, source: 'default' };

export const SPLIT_COST_KEYS = [
  'defaultInputPer1M',
  'defaultOutputPer1M',
  'strongInputPer1M',
  'strongOutputPer1M',
  'visionInputPer1M',
  'visionOutputPer1M',
] as const;
export type SplitCostKey = (typeof SPLIT_COST_KEYS)[number];

/** A split-rate field as the backend sent it, or undefined when it is missing or malformed. */
const splitField = (raw: unknown): ResolvedField<number> | undefined => {
  if (!isRecord(raw)) return undefined;
  const { value, source } = raw;
  if (value !== null && !isFiniteNumber(value)) return undefined;
  return {
    value,
    source: FIELD_SOURCES.includes(source as FieldSource) ? (source as FieldSource) : 'default',
  };
};

/**
 * The six split rates, only when the backend sent ALL of them. A backend that predates split
 * rates sends none, and the card must then keep today's blended UI and save payload exactly.
 */
export const normalizeSplitCosts = (
  rawAi: Record<string, unknown>
): Partial<PlatformSettings['ai']> => {
  const fields = SPLIT_COST_KEYS.map((key) => [key, splitField(rawAi[key])] as const);
  if (fields.some(([, value]) => value === undefined)) return {};
  return { ...Object.fromEntries(fields), splitCostsSupported: true };
};

/**
 * Which platform secret each provider authenticates with. Mirrors
 * PLATFORM_AI_KEY_BY_PROVIDER on the backend — spelled out rather than derived
 * from the provider name so a rename on either side is a type error here, not a
 * silently wrong key slot at runtime.
 */
/**
 * The answer to "does the managed AI key work". `ok: false` with a `reason` is a SUCCESSFUL
 * response — the provider's own words ("Incorrect API key provided", "model does not exist")
 * are what tell an admin which thing to go and fix.
 */
export type ManagedAiTestResult = {
  ok: boolean;
  provider?: string;
  model?: string;
  latencyMs?: number;
  reason?: string;
};

export const AI_KEY_SLOT_BY_PROVIDER: Record<AIProvider, PlatformSecretKey | null> = {
  openai: 'ai.openai_api_key',
  anthropic: 'ai.anthropic_api_key',
  deepseek: 'ai.deepseek_api_key',
  perplexity: 'ai.perplexity_api_key',
  qwen: 'ai.qwen_api_key',
  custom: 'ai.custom_api_key',
  ollama: null,
  bedrock: null,
};

const normalize = (raw: RawPlatformSettings): PlatformSettings => {
  const secrets = Object.fromEntries(
    ALL_SECRET_KEYS.map((key) => [key, raw.secrets?.[key] ?? UNSET_SECRET])
  ) as Record<PlatformSecretKey, SecretStatus>;
  // An older backend reported only the OpenAI key, under `ai.apiKey`.
  if (!raw.secrets && raw.ai.apiKey) secrets['ai.openai_api_key'] = raw.ai.apiKey;
  if (!raw.secrets && raw.storage.accessKeyId) {
    secrets['storage.s3_access_key_id'] = raw.storage.accessKeyId;
  }
  if (!raw.secrets && raw.storage.secretAccessKey) {
    secrets['storage.s3_secret_access_key'] = raw.storage.secretAccessKey;
  }

  const reasoning = normalizeReasoning(raw.reasoning);
  const kb = normalizeKb(raw.kb);
  const customApi = normalizeCustomApi(raw.customApi);
  const confluenceRemovalHold = normalizeConfluenceRemovalHold(raw.confluenceRemovalHold);
  const ingestion = normalizeIngestion(raw.ingestion);
  const ing = isRecord(raw.ingestion) ? raw.ingestion : undefined;
  const embeddingThreads = normalizeEmbeddingThreads(ing?.embeddingThreads);
  const fairOrder = normalizeFairOrder(ing?.fairOrder);
  const presence = normalizePresence(ing?.presence);
  const analysisHourly = normalizeAnalysisHourly(raw.analysisHourly);
  const drafts = normalizeDrafts(raw.drafts);
  const searchRequestDeadline = normalizeSearchDeadline(raw.searchRequestDeadline);
  const provider = field(raw.ai.provider);
  const effectiveProvider = provider.value ?? 'openai';
  return {
    ai: {
      provider: provider.value ? provider : { value: 'openai', source: 'default' },
      defaultModel: field(raw.ai.defaultModel),
      strongModel: field(raw.ai.strongModel),
      visionModel: field(raw.ai.visionModel),
      defaultCostPer1k: field(raw.ai.defaultCostPer1k),
      strongCostPer1k: field(raw.ai.strongCostPer1k),
      visionCostPer1k: field(raw.ai.visionCostPer1k),
      ...normalizeSplitCosts(raw.ai as Record<string, unknown>),
      baseUrl: field(raw.ai.baseUrl),
      organization: field(raw.ai.organization),
      bedrockRegion: field(raw.ai.bedrockRegion),
      bedrockRoleArn: field(raw.ai.bedrockRoleArn),
      bedrockExternalId: field(raw.ai.bedrockExternalId),
      bedrockUseInstanceProfile: field(raw.ai.bedrockUseInstanceProfile),
      bedrockInferenceProfileArn: field(raw.ai.bedrockInferenceProfileArn),
      keySlot: raw.ai.keySlot ?? AI_KEY_SLOT_BY_PROVIDER[effectiveProvider],
      baseUrlEditable: raw.ai.baseUrlEditable ?? false,
      apiKey: raw.ai.apiKey ?? null,
      bedrockAccessKeyId: raw.ai.bedrockAccessKeyId ?? UNSET_SECRET,
      bedrockSecretAccessKey: raw.ai.bedrockSecretAccessKey ?? UNSET_SECRET,
    },
    storage: {
      driver: field(raw.storage.driver),
      // Absent on an older backend: fall back to the pre-selected driver, which
      // is what that backend resolved uploads with anyway.
      effectiveDriver: raw.storage.effectiveDriver ?? raw.storage.driver?.value ?? 'local',
      envS3Configured: raw.storage.envS3Configured ?? false,
      endpoint: field(raw.storage.endpoint),
      region: field(raw.storage.region),
      bucket: field(raw.storage.bucket),
      prefix: field(raw.storage.prefix),
      forcePathStyle: field(raw.storage.forcePathStyle),
      roleArn: field(raw.storage.roleArn),
      externalId: field(raw.storage.externalId),
      accessKeyId: raw.storage.accessKeyId ?? UNSET_SECRET,
      secretAccessKey: raw.storage.secretAccessKey ?? UNSET_SECRET,
    },
    secrets,
    // Passed through only when the backend reports it: the card says so rather than
    // inventing a default the server may not be using.
    ...(raw.database?.freeSharedRetentionDays
      ? {
          database: {
            freeSharedRetentionDays: raw.database.freeSharedRetentionDays,
            ...(normaliseStatementTimeoutMs(raw.database.apiStatementTimeoutMs) !== undefined
              ? {
                  apiStatementTimeoutMs: normaliseStatementTimeoutMs(
                    raw.database.apiStatementTimeoutMs
                  ),
                }
              : {}),
          },
        }
      : {}),
    ...(reasoning ? { reasoning } : {}),
    ...(kb ? { kb } : {}),
    ...(customApi ? { customApi } : {}),
    ...(confluenceRemovalHold ? { confluenceRemovalHold } : {}),
    ...normalizeRoutingBlock(raw.routing),
    ...(ingestion ? { ingestion } : {}),
    ...(embeddingThreads ? { embeddingThreads } : {}),
    ...(fairOrder ? { fairOrder } : {}),
    ...(presence ? { presence } : {}),
    ...(analysisHourly ? { analysisHourly } : {}),
    ...(drafts ? { drafts } : {}),
    ...(searchRequestDeadline ? { searchRequestDeadline } : {}),
  };
};

const BASE = '/api/admin/platform/settings';

/**
 * GET /settings/free-starter (BE #1112): Free's one-time knowledge-base / history-import allowance
 * on our key, in micros. `null` = a backend without the route (404) or a block we do not know.
 */
export type FreeStarterSettings = {
  kbAllowanceMicros: { value: number; source: FieldSource; min: number; max: number };
};

export const normalizeFreeStarter = (raw: unknown): FreeStarterSettings | null => {
  if (!isRecord(raw) || !isRecord(raw.kbAllowanceMicros)) return null;
  const { value, source, min, max } = raw.kbAllowanceMicros;
  if (!isFiniteNumber(value) || !isFiniteNumber(min) || !isFiniteNumber(max)) return null;
  const known: FieldSource = source === 'db' || source === 'env' ? source : 'default';
  return { kbAllowanceMicros: { value, source: known, min, max } };
};

export const platformSettingsService = {
  /** GET effective values + per-field source + secret status. */
  get: async (): Promise<PlatformSettings> => {
    const res = await apiClient.get<{ data: RawPlatformSettings }>(BASE);
    return normalize(res.data.data);
  },

  /**
   * The model catalog per provider. The org-scoped `/api/ai/models` can't serve
   * the console (no org context under platform scope), so this is its global-admin
   * twin — one call returns every provider's list.
   */
  models: async (): Promise<Record<AIProvider, AIModel[]>> => {
    const res = await apiClient.get<{ data: { models: Record<AIProvider, AIModel[]> } }>(
      `${BASE}/ai/models`
    );
    return res.data.data.models;
  },

  /**
   * The Bedrock models the PLATFORM's stored credentials can see, live from AWS. `payload` null +
   * `reason` when there is none; a backend without this route (404) reads as `error`, so the
   * console keeps its built-in list.
   */
  bedrockModels: async (region: string): Promise<BedrockDiscovery> => {
    try {
      const res = await apiClient.get(
        `${BASE}/ai/bedrock/models?region=${encodeURIComponent(region)}`
      );
      return normalizeBedrockDiscovery(res.data);
    } catch {
      return { payload: null, reason: 'error' };
    }
  },

  /** PATCH the managed-AI provider/model/cost defaults (only the fields present are persisted). */
  updateAi: async (input: ManagedAiInput): Promise<void> => {
    await apiClient.patch(`${BASE}/ai`, input);
  },

  /** PATCH the default-storage non-secret config. Include driver:'s3' with any S3 field. */
  updateStorage: async (input: DefaultStorageInput): Promise<void> => {
    await apiClient.patch(`${BASE}/storage`, input);
  },

  /** PATCH the no-active-plan managed-database retention window (BYODB §3.4). Applies to future stamps only. */
  updateDatabase: async (input: PlatformDatabaseInput): Promise<void> => {
    await apiClient.patch(`${BASE}/database`, input);
  },

  /** PATCH the knowledge-base capture settings (`kb.capture_ai_question`). */
  updateKb: async (input: PlatformKbInput): Promise<void> => {
    await apiClient.patch(`${BASE}/kb`, input);
  },

  /** PUT the custom API health thresholds (`custom_api.health`, 2026-10-14). */
  updateCustomApiHealth: async (input: PlatformCustomApiInput): Promise<void> => {
    await apiClient.put(`${BASE}/custom-api`, input);
  },

  /** PUT when a Confluence sync holds a removal (`kb.confluence_removal_hold`). */
  updateConfluenceRemovalHold: async (body: {
    sharePercent: number;
    windowHours: number;
  }): Promise<void> => {
    await apiClient.put(`${BASE}/confluence-removal-hold`, body);
  },

  /** PUT the hourly AI call limit / live reserve: a non-empty subset (`analysis-hourly`). */
  updateAnalysisHourly: async (input: PlatformAnalysisHourlyInput): Promise<void> => {
    await apiClient.put(`${BASE}/analysis-hourly`, input);
  },

  /** PUT the thread search request time limit: a partial (`search-deadline`). */
  updateSearchDeadline: async (input: PlatformSearchDeadlineInput): Promise<void> => {
    await apiClient.put(`${BASE}/search-deadline`, input);
  },

  /** GET Free's KB starter allowance; null on a backend without the route (404). */
  getFreeStarter: async (): Promise<FreeStarterSettings | null> => {
    try {
      const res = await apiClient.get<{ data: unknown }>(`${BASE}/free-starter`);
      return normalizeFreeStarter(res.data.data);
    } catch (error) {
      if (getErrorStatus(error) === 404) return null;
      throw error;
    }
  },

  /** PUT Free's KB starter allowance: whole micros (0–100,000,000). */
  updateFreeStarter: async (kbAllowanceMicros: number): Promise<void> => {
    await apiClient.put(`${BASE}/free-starter`, { kbAllowanceMicros });
  },

  /** PUT the suggested-answer drafting settings (`drafts`): a non-empty subset. */
  updateDrafts: async (input: PlatformDraftsInput): Promise<void> => {
    await apiClient.put(`${BASE}/drafts`, input);
  },

  /** PUT the mail-import limits (`ingestion.*`): a partial body, only the fields sent are saved. */
  updateIngestion: async (input: PlatformIngestionInput): Promise<void> => {
    await apiClient.put(`${BASE}/ingestion`, input);
  },

  /** PATCH the routing-proposal settings (`routing.*`): any non-empty subset (proposals + pattern caps). */
  updateRouting: async (input: PlatformRoutingInput): Promise<void> => {
    await apiClient.patch(`${BASE}/routing`, input);
  },

  /**
   * PUT-like PATCH of the reasoning settings: the body REPLACES the whole stored value, so send
   * the complete object; `{}` clears it. Answers with the saved block, read through the same
   * normalizer as GET (undefined only if the server answered in a shape this build cannot read).
   */
  updateReasoning: async (input: ReasoningInput): Promise<PlatformReasoning | undefined> => {
    const res = await apiClient.patch<{ data: unknown }>(`${BASE}/reasoning`, input);
    return normalizeReasoning(res.data.data);
  },

  /**
   * Store (encrypt) a platform secret. The value is never returned back.
   *
   * The backend checks the credential against its provider first and answers 400 with
   * `PLATFORM_SECRET_REJECTED` if it is refused — nothing is stored. `force` re-sends past
   * that, which an admin needs when the provider itself is down.
   */
  setSecret: async (
    key: PlatformSecretKey,
    value: string,
    options?: { force?: boolean }
  ): Promise<SecretSaveResult> => {
    const res = await apiClient.patch<{ data: SecretSaveResult }>(`${BASE}/secret`, {
      key,
      value,
      ...(options?.force ? { force: true } : {}),
    });
    return res.data.data;
  },

  /** Remove a platform secret's DB row so resolution falls back to env. */
  clearSecret: async (key: PlatformSecretKey): Promise<void> => {
    await apiClient.patch(`${BASE}/secret`, { key, clear: true });
  },

  /** Probe the proposed storage config + resolved (DB→env) creds before saving. */
  testStorage: async (input: DefaultStorageInput): Promise<StorageTestResult> => {
    const res = await apiClient.post<{ data: StorageTestResult }>(`${BASE}/storage/test`, input);
    return res.data.data;
  },

  /**
   * Ask the managed AI provider to answer, with the key that is STORED.
   *
   * ⚠️ Takes no input, unlike `testStorage`. The key lives in `platform_secrets` and is never
   * sent to the browser, so there is nothing a draft could contribute — this tests what
   * managed workspaces will actually run on, which is the only useful question.
   */
  testManagedAi: async (): Promise<ManagedAiTestResult> => {
    const res = await apiClient.post<{ data: ManagedAiTestResult }>(`${BASE}/ai/test`, {});
    return res.data.data;
  },
};
