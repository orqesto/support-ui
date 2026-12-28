import { apiClient } from '@/lib/api-client';
import { EVERY_TEAM_HEADER } from '@/lib/everyTeamHeader';
import { logger } from '@/lib/logger';

export * from './kbRangeTypes';
import { kbHistoryRange } from './kbRangeApi';
import {
  countGmailMessages,
  countImapMessages,
  type GmailCountResult,
  type ImapCountResult,
  type MissingMessageSample,
} from './mailboxCountApi';
import {
  markImportedOn,
  normalizeMarkImportedWarning,
  type MarkImportedWarning,
} from './markImportedWarning';

export { normalizeMarkImportedWarning, type MarkImportedWarning };

// Integration-specific config types
export type EmailConfig = {
  host: string;
  port: number;
  user: string;
  password: string;
  secure: boolean;
  /**
   * Extra addresses this same mailbox takes delivery on, e.g. per-country
   * storefronts all routing into one inbox. Declaring one tells direction
   * detection that mail from it is OURS — see `SourceAliasEditor` for why that
   * is a consequential switch and not a label.
   */
  aliases?: string[];
};

export type GmailConfig = {
  clientId: string;
  clientSecret: string;
  searchQuery: string;
  maxResults: number;
  /**
   * Extra addresses this same mailbox takes delivery on, e.g. per-country
   * storefronts all routing into one inbox. Declaring one tells direction
   * detection that mail from it is OURS — see `SourceAliasEditor` for why that
   * is a consequential switch and not a label.
   */
  aliases?: string[];
};

export type JiraConfig = {
  apiUrl: string;
  email: string;
  apiToken: string;
  projectKey: string;
};

// Confluence content-source config (synced into the KB). Atlassian basic-auth;
// spaceKeys is always an array (the card parses the comma/space input before save).
export type ConfluenceConfig = {
  baseUrl: string;
  email: string;
  apiToken: string;
  spaceKeys: string[];
  syncIntervalMinutes?: number;
  // Page-tree picker (opt-in): sync ONLY these page ids; empty/absent = sync nothing.
  selectedPageIds?: string[];
  // Native folder ids selected for RECURSIVE KB sync (all nested pages).
  selectedFolderIds?: string[];
  // Department visibility for synced pages (confidentiality scope):
  //   undefined → legacy: leave existing scoping untouched.
  //   []        → org-wide (every department's AI can cite these pages).
  //   [a, b, …] → scoped to those departments only.
  departmentIds?: number[];
};

export type ConfluenceSpace = { id: string; key: string; name: string };

export type ConfluencePageNode = {
  id: string;
  title: string;
  parentId: string | null;
  parentType?: string | null;
  spaceKey: string;
  // KB state, populated only when listing by a saved integrationId (the live catalog).
  // `processed` = a documentation row exists for this page; `docId` is its id (used to
  // Remove-from-KB). Absent on the pre-save `config` listing path.
  processed?: boolean;
  docId?: number | null;
  status?: string | null;
  enabled?: boolean | null;
  selected?: boolean;
};

export type ConfluenceFolderNode = {
  id: string;
  title: string;
  parentId: string | null;
  parentType?: string | null;
  // True when this folder is in the workspace's persisted KB selection.
  selected?: boolean;
};

export type TelegramConfig = {
  botToken: string;
};

export type SlackConfig = {
  botToken: string;
  signingSecret: string;
};

/**
 * WhatsApp Business (Meta Cloud API), BYO per tenant. Three of these are secrets and the
 * BE returns them masked (`first4••••••••last4`); re-saving the mask is safe because the
 * BE restores the stored value for any field still carrying the mask character.
 */
export type WhatsAppConfig = {
  phoneNumberId: string;
  wabaId?: string;
  accessToken: string;
  appSecret: string;
  verifyToken: string;
};

export type OpenAIConfig = {
  apiKey: string;
  baseUrl?: string;
  organization?: string;
  defaultChatModel?: string;
};

export type AnthropicConfig = {
  apiKey: string;
  baseUrl?: string;
  defaultModel?: string;
};

export type DeepSeekConfig = {
  apiKey: string;
  baseUrl?: string;
  defaultModel?: string;
};

export type PerplexityConfig = {
  apiKey: string;
  baseUrl?: string;
  defaultModel?: string;
};

export type LocalEmbeddingsConfig = {
  model: string;
  dimensions: number;
  quantized: boolean;
};

export type BedrockConfig = {
  region: string;
  // Static AWS keys (optional) — pasted in the UI, stored encrypted, same as
  // the OpenAI/Anthropic apiKey. When set, used directly (no env / no role).
  accessKeyId?: string;
  secretAccessKey?: string;
  roleArn: string;
  externalId: string;
  // Self-hosted only: authenticate via the box's EC2 instance profile (IMDS),
  // ignoring any env/pasted keys. Gated server-side by BEDROCK_ALLOW_INSTANCE_PROFILE.
  useInstanceProfile?: boolean;
  defaultModel: string;
  inferenceProfileArn?: string;
};

export type CustomConfig = {
  displayName: string;
  baseUrl: string;
  apiKey?: string;
  defaultChatModel: string;
};

// Base integration type
/**
 * Why a mailbox is not being polled right now.
 *
 * A source whose connect or run fails is held down for 15m → 30m → 1h and skipped by every
 * poll in between. That state lives in redis, not in the `message_sources` row, so until
 * the backend started reporting it there was no way for a card to know — a mailbox that
 * had been down all evening rendered exactly like a working one.
 */
export type SyncHoldReason = 'auth_failed' | 'unreachable' | 'run_failures' | 'unknown';

export type SyncHold = {
  reason: SyncHoldReason;
  /** Milliseconds until the next attempt. Null when the backend had no TTL to report. */
  retryInMs: number | null;
  since: number | null;
};

const HOLD_REASONS: readonly SyncHoldReason[] = [
  'auth_failed',
  'unreachable',
  'run_failures',
  'unknown',
];

/**
 * Tolerate both shapes, per the version-skew rule in CLAUDE.md.
 *
 * ⚠️ This frontend deploys on a push to `main`; the backend ships on a `vX.Y.Z` tag. So a
 * build of this file WILL run against a backend that does not send `syncHold` at all, and
 * against one that sends a reason this build has never heard of.
 *
 * ⛔ Undefined means "nothing to report", NOT "healthy" — the caller must render nothing,
 * because claiming a source is fine is a different claim from having no information.
 */
export const normalizeSyncHold = (raw: unknown): SyncHold | null => {
  if (raw === null || typeof raw !== 'object') return null;

  const { reason, retryInMs, since } = raw as {
    reason?: unknown;
    retryInMs?: unknown;
    since?: unknown;
  };

  return {
    reason: HOLD_REASONS.includes(reason as SyncHoldReason)
      ? (reason as SyncHoldReason)
      : 'unknown',
    retryInMs: typeof retryInMs === 'number' && retryInMs > 0 ? retryInMs : null,
    since: typeof since === 'number' && Number.isFinite(since) ? since : null,
  };
};

/** Pages that Confluence syncs removed from the knowledge base (`since`–`until`, ISO times). */
export interface ConfluenceRemovalNotice {
  missing: number;
  moved: number;
  notBack: number;
  since: string;
  until: string;
}

export type BaseIntegration = {
  id: number;
  organizationId: number;
  name: string;
  type:
    | 'email'
    | 'gmail'
    | 'jira'
    | 'telegram'
    | 'slack'
    | 'whatsapp'
    | 'openai'
    | 'anthropic'
    | 'deepseek'
    | 'perplexity'
    | 'qwen'
    | 'ollama'
    | 'bedrock'
    | 'custom'
    | 'local_embeddings'
    | 'confluence';
  enabled: boolean;
  departmentId?: number | null;
  // Message sources: the canonical mailbox address, plain text, lower-cased (Gmail rows;
  // null on rows that predate the column). Absent on an older backend.
  mailboxAddress?: string | null;
  isDefault?: boolean;
  isKnowledgeBase?: boolean; // If true, extract Q&A pairs for KB (email/gmail only)
  // The KB cutoff: conversations received BEFORE this are mined, after it they are
  // ordinary requests. Stamped server-side when KB is switched on and cleared when it
  // is switched off — there is no client-settable cutoff, so treat this as read-only.
  kbMarkedAt?: string | null;
  // Per-source acknowledgment auto-reply template (#19/#20). Only meaningful
  // on email/gmail sources; the runtime skips other channels. Body supports
  // {{customer_name}}, {{tracking_url}}, {{original_subject}} tokens.
  autoReplyEnabled?: boolean | null;
  autoReplySubject?: string | null;
  autoReplyBody?: string | null;
  createdAt: string;
  updatedAt: string;
  hasCredentials?: boolean;
  // Content-source (Confluence) last-sync observability — surfaced on the card.
  lastSyncStatus?: 'syncing' | 'success' | 'failed' | null;
  lastSyncedAt?: string | null;
  lastSyncError?: string | null;
  lastSyncedPageCount?: number | null;
  /** Confluence: pages syncs removed since the last dismissal. Absent on an older backend. */
  removalNotice?: ConfluenceRemovalNotice | null;
  // Message sources: when the source's last COMPLETED poll ran; null = never polled. Sent by
  // every backend that lists message sources (a plain column of the row). See lib/pausedSourceState.
  lastCheckAt?: string | null;
  // Why this source is not currently syncing (email/gmail only). Absent on an older
  // backend — see normalizeSyncHold. Null means "polling normally".
  syncHold?: SyncHold | null;
  // A mark-read / label problem from the last poll (support-service#1229). Absent on an older backend.
  markImportedWarning?: MarkImportedWarning | null;
  // AI providers only: what this workspace pays the provider, USD per 1M tokens. Both set or
  // both null; null means "use the published list price". Absent on an older backend.
  inputCostPer1M?: number | null;
  outputCostPer1M?: number | null;
};

// Type-specific integrations
export type EmailIntegration = BaseIntegration & {
  type: 'email';
  config: EmailConfig;
};

export type GmailIntegration = BaseIntegration & {
  type: 'gmail';
  config: GmailConfig;
};

export type JiraIntegration = BaseIntegration & {
  type: 'jira';
  config: JiraConfig;
};

export type ConfluenceIntegration = BaseIntegration & {
  type: 'confluence';
  config: ConfluenceConfig;
};

export type TelegramIntegration = BaseIntegration & {
  type: 'telegram';
  config: TelegramConfig;
};

export type WhatsAppIntegration = BaseIntegration & {
  type: 'whatsapp';
  config: WhatsAppConfig;
};

export type SlackIntegration = BaseIntegration & {
  type: 'slack';
  config: SlackConfig;
};

export type OpenAIIntegration = BaseIntegration & {
  type: 'openai';
  config: OpenAIConfig;
};

export type AnthropicIntegration = BaseIntegration & {
  type: 'anthropic';
  config: AnthropicConfig;
};

export type DeepSeekIntegration = BaseIntegration & {
  type: 'deepseek';
  config: DeepSeekConfig;
};

export type PerplexityIntegration = BaseIntegration & {
  type: 'perplexity';
  config: PerplexityConfig;
};

export type LocalEmbeddingsIntegration = BaseIntegration & {
  type: 'local_embeddings';
  config: LocalEmbeddingsConfig;
};

export type QwenConfig = {
  apiKey: string;
  baseUrl?: string;
  defaultModel?: string;
};

export type QwenIntegration = BaseIntegration & {
  type: 'qwen';
  config: QwenConfig;
};

export type OllamaConfig = {
  baseUrl?: string;
  defaultModel?: string;
};

export type OllamaIntegration = BaseIntegration & {
  type: 'ollama';
  config: OllamaConfig;
};

export type BedrockIntegration = BaseIntegration & {
  type: 'bedrock';
  config: BedrockConfig;
};

export type CustomIntegration = BaseIntegration & {
  type: 'custom';
  config: CustomConfig;
};

export type Integration =
  | EmailIntegration
  | GmailIntegration
  | JiraIntegration
  | TelegramIntegration
  | SlackIntegration
  | WhatsAppIntegration
  | OpenAIIntegration
  | AnthropicIntegration
  | DeepSeekIntegration
  | PerplexityIntegration
  | LocalEmbeddingsIntegration
  | QwenIntegration
  | OllamaIntegration
  | BedrockIntegration
  | CustomIntegration
  | ConfluenceIntegration;

export type SourceDepartmentLink = {
  id: number;
  departmentId: number;
  isDefault: boolean;
  priority: number;
  autoReplyEnabled: boolean;
  name: string;
  slug: string;
  color: string | null;
};

export type ApiResponse<T> = {
  success: boolean;
  data?: T;
  error?: string;
  message?: string;
  action?: 'created' | 'updated'; // Backend returns this for upsert operations
  kbMiningDeferred?: 'plan_inactive'; // upsert: KB is on but nothing is mined (no active plan)
};

// Generic integrations service (for listing all)
// MissingMessageSample, GmailCountResult and ImapCountResult live in `./mailboxCountApi` beside
// the counts that return them (modularity task F2). Re-exported for existing importers.
export type { GmailCountResult, ImapCountResult, MissingMessageSample };

export const integrationsService = {
  /** `everyTeam`: the whole workspace's list, whatever team is selected in the header. */
  getAll: async (options?: { everyTeam?: boolean }): Promise<ApiResponse<Integration[]>> => {
    const response = await apiClient.get<{ success: boolean; data: Integration[] }>(
      '/api/integrations',
      options?.everyTeam ? { headers: { [EVERY_TEAM_HEADER]: 'true' } } : undefined
    );
    // Normalised here rather than at the card, so every consumer of this list sees the
    // same shape whichever backend answered.
    const data = response.data.data.map((integration) => ({
      ...integration,
      syncHold: normalizeSyncHold((integration as { syncHold?: unknown }).syncHold),
      // A note from a poll before the setting was switched off would linger for up to 24 h.
      markImportedWarning: markImportedOn(integration.config)
        ? normalizeMarkImportedWarning(
            (integration as { markImportedWarning?: unknown }).markImportedWarning
          )
        : null,
    }));
    return { success: response.data.success, data };
  },

  // Check if ANY organization has enabled email integrations (system-wide)
  hasAnyEmailIntegrations: async (): Promise<boolean> => {
    try {
      // Make request without organization context to get all integrations
      const response = await apiClient.get<{ success: boolean; data: Integration[] }>(
        '/api/integrations',
        {
          headers: {
            'X-Skip-Org-Context': 'true', // Signal to bypass org filtering
          },
        }
      );

      const emailIntegrations =
        response.data.data?.filter(
          (integration) =>
            integration.enabled && (integration.type === 'email' || integration.type === 'gmail')
        ) ?? [];

      return emailIntegrations.length > 0;
    } catch (error) {
      logger.error('Failed to check for email integrations:', error);
      return false;
    }
  },

  getById: async (id: number, type: string): Promise<ApiResponse<Integration>> => {
    const response = await apiClient.get<{ success: boolean; data: Integration }>(
      `/api/integrations/${id}?type=${encodeURIComponent(type)}`
    );
    return { success: response.data.success, data: response.data.data };
  },

  delete: async (id: number, type: string): Promise<ApiResponse<void>> => {
    const response = await apiClient.delete<{ success: boolean }>(
      `/api/integrations/${id}?type=${encodeURIComponent(type)}`
    );
    return { success: response.data.success };
  },

  test: async (
    id: number,
    type: string
  ): Promise<ApiResponse<{ success: boolean; message: string }>> => {
    const response = await apiClient.post<{ success: boolean; message: string }>(
      `/api/integrations/${id}/test?type=${encodeURIComponent(type)}`
    );
    // `message` says why a test failed; every card shows it.
    return {
      success: response.data.success,
      data: response.data,
      message: response.data.message,
    };
  },

  /**
   * Pull the WABA's message templates from Meta and refresh the local cache.
   *
   * A cache refresh, not a merge: Meta owns approval, so whatever it returns replaces what
   * we hold. Returns 400 naming `wabaId` when the source was saved without a WhatsApp
   * Business Account ID — the usual reason a sync appears to do nothing.
   */
  syncWhatsAppTemplates: async (
    id: number
  ): Promise<ApiResponse<{ synced: number; approved: number }>> => {
    const response = await apiClient.post<{
      success: boolean;
      data: { synced: number; approved: number };
      message?: string;
    }>(`/api/integrations/${id}/whatsapp-templates/sync`);
    return { success: response.data.success, data: response.data.data };
  },

  /** Whether the backend has a shared Confluence service account (self-hosted no-creds flow). */
  getConfluenceEnvStatus: async (): Promise<ApiResponse<{ envConfigured: boolean }>> => {
    const response = await apiClient.get<{ success: boolean; data: { envConfigured: boolean } }>(
      '/api/integrations/confluence/env-status'
    );
    return { success: response.data.success, data: response.data.data };
  },

  /** List the spaces the credentials (env service account or per-workspace) can access. */
  listConfluenceSpaces: async (payload: {
    integrationId?: number;
    config?: { baseUrl: string; email: string; apiToken: string };
  }): Promise<ApiResponse<{ spaces: ConfluenceSpace[]; mode: string; envConfigured: boolean }>> => {
    const response = await apiClient.post<{
      success: boolean;
      data: { spaces: ConfluenceSpace[]; mode: string; envConfigured: boolean };
    }>('/api/integrations/confluence/spaces', payload);
    return { success: response.data.success, data: response.data.data };
  },

  /** List a space's pages + folders for the browse-and-select picker (by saved id or config). */
  listConfluencePages: async (payload: {
    integrationId?: number;
    config?: { baseUrl: string; email: string; apiToken: string; spaceKeys: string[] };
    spaceKey?: string;
  }): Promise<ApiResponse<{ pages: ConfluencePageNode[]; folders: ConfluenceFolderNode[] }>> => {
    const response = await apiClient.post<{
      success: boolean;
      data: { pages: ConfluencePageNode[]; folders: ConfluenceFolderNode[] };
    }>('/api/integrations/confluence/pages', payload);
    return { success: response.data.success, data: response.data.data };
  },

  /** Promote ONE visible Confluence page into the KB (download + chunk + embed). */
  processConfluencePage: async (
    integrationId: number,
    pageId: string
  ): Promise<ApiResponse<{ docId: number; title: string; status: string }>> => {
    const response = await apiClient.post<{
      success: boolean;
      data: { docId: number; title: string; status: string };
    }>(`/api/integrations/confluence/pages/${encodeURIComponent(pageId)}/process`, {
      integrationId,
    });
    return { success: response.data.success, data: response.data.data };
  },

  /** Add a native folder to the KB selection and process it RECURSIVELY (all nested pages). */
  processConfluenceFolder: async (
    integrationId: number,
    folderId: string
  ): Promise<ApiResponse<{ queued: boolean; folderId: string }>> => {
    const response = await apiClient.post<{
      success: boolean;
      data: { queued: boolean; folderId: string };
    }>(`/api/integrations/confluence/folders/${encodeURIComponent(folderId)}/process`, {
      integrationId,
    });
    return { success: response.data.success, data: response.data.data };
  },

  /** Remove a folder from the KB selection (stops future re-expansion; keeps ingested docs). */
  removeConfluenceFolder: async (
    integrationId: number,
    folderId: string
  ): Promise<ApiResponse<{ folderId: string; removed: boolean }>> => {
    const response = await apiClient.delete<{
      success: boolean;
      data: { folderId: string; removed: boolean };
    }>(`/api/integrations/confluence/folders/${encodeURIComponent(folderId)}`, {
      data: { integrationId },
    });
    return { success: response.data.success, data: response.data.data };
  },

  /** Stop showing the removals up to `until`, the time the notice carried; later ones stay. */
  dismissConfluenceRemovalNotice: async (integrationId: number, until: string): Promise<void> => {
    await apiClient.post('/api/integrations/confluence/removal-notice/dismiss', {
      integrationId,
      until,
    });
  },

  /** Manually trigger a content-source (Confluence) re-sync — the "Sync now" button. */
  syncNow: async (id: number): Promise<ApiResponse<{ success: boolean; message: string }>> => {
    const response = await apiClient.post<{ success: boolean; message: string }>(
      `/api/integrations/${id}/sync`
    );
    return { success: response.data.success, data: response.data };
  },

  testImapConfig: async (config: {
    host?: string;
    port?: number;
    user?: string;
    password?: string;
    secure?: boolean;
    integrationId?: number;
    searchCriteria?: string;
    lookbackDays?: number;
  }): Promise<
    ApiResponse<{
      success: boolean;
      message: string;
      details?: { messageCount: number; searchCriteria: string; lookbackDays: number };
    }>
  > => {
    const response = await apiClient.post<{
      success: boolean;
      message: string;
      details?: { messageCount: number; searchCriteria: string; lookbackDays: number };
    }>('/api/integrations/test-imap', config);
    return { success: response.data.success, data: response.data };
  },

  countGmailMessages,
  countImapMessages,
  kbHistoryRange,

  upsert: async (data: {
    name: string;
    type: string;
    enabled?: boolean;
    isKnowledgeBase?: boolean;
    config: Record<string, unknown>;
    /**
     * CREATE only: link the new source to these departments in the SAME transaction
     * as the insert (BE `linkNewSourceDepartments`). Sending them here instead of via
     * a follow-up PUT closes the window where an enabled source is already ingesting
     * with zero links — everything it receives in that gap lands in needs_routing
     * under an arbitrary department. Ignored on update; later edits go through
     * `setSourceDepartments`, which diffs links instead of replacing them.
     */
    departmentIds?: number[];
    defaultDepartmentId?: number;
  }): Promise<ApiResponse<Integration>> => {
    const response = await apiClient.post<ApiResponse<Integration>>('/api/integrations', data);
    return {
      success: response.data.success,
      data: response.data.data,
      action: response.data.action,
      kbMiningDeferred: response.data.kbMiningDeferred,
    };
  },

  /**
   * `type` is REQUIRED, not optional: ids repeat across `message_sources` and `ai_providers`,
   * so the PATCH handler refuses an update without it ("Integration type is required for
   * updates to avoid ID collision"). It was typed optional, and three callers omitted it —
   * Gmail "Start sync" (prod, 2026-09-18: the source stayed paused), and both sync-range
   * dialogs. Required here, a caller that forgets it no longer compiles.
   */
  update: async (
    id: number,
    data: { type: string } & Partial<{
      name: string;
      enabled: boolean;
      config: Record<string, unknown>;
      isKnowledgeBase: boolean;
    }>
  ): Promise<
    ApiResponse<Integration> & { importRestarted: boolean; kbMiningDeferred?: 'plan_inactive' }
  > => {
    const response = await apiClient.patch<{
      success: boolean;
      data: Integration;
      importRestarted?: unknown;
      kbMiningDeferred?: 'plan_inactive';
    }>(`/api/integrations/${id}`, data);
    return {
      success: response.data.success,
      data: response.data.data,
      // A mailbox whose import start moved earlier restarts its import. Absent on an older
      // backend, and read strictly: only `true` means an import was started.
      importRestarted: response.data.importRestarted === true,
      kbMiningDeferred: response.data.kbMiningDeferred,
    };
  },

  getSourceDepartments: async (
    id: number,
    options?: { everyTeam?: boolean }
  ): Promise<ApiResponse<SourceDepartmentLink[]>> => {
    const response = await apiClient.get<{
      success: boolean;
      data: SourceDepartmentLink[];
    }>(
      `/api/integrations/${id}/departments`,
      options?.everyTeam ? { headers: { [EVERY_TEAM_HEADER]: 'true' } } : undefined
    );
    return { success: response.data.success, data: response.data.data };
  },

  setSourceDepartments: async (
    id: number,
    departmentIds: number[],
    defaultDepartmentId?: number
  ): Promise<ApiResponse<void>> => {
    const response = await apiClient.put<{ success: boolean }>(
      `/api/integrations/${id}/departments`,
      { departmentIds, defaultDepartmentId }
    );
    return { success: response.data.success };
  },

  updateSourceDepartmentLink: async (
    sourceId: number,
    linkId: number,
    patch: { autoReplyEnabled?: boolean; isDefault?: boolean; priority?: number }
  ): Promise<ApiResponse<void>> => {
    const response = await apiClient.patch<{ success: boolean }>(
      `/api/integrations/${sourceId}/departments/${linkId}`,
      patch
    );
    return { success: response.data.success };
  },

  // What this workspace pays its AI provider (USD per 1M tokens). Both or neither — null clears.
  updateAiCostRates: async (
    id: number,
    rates: { inputCostPer1M: number | null; outputCostPer1M: number | null }
  ): Promise<
    ApiResponse<{ id: number; inputCostPer1M: number | null; outputCostPer1M: number | null }>
  > => {
    const response = await apiClient.patch<{
      success: boolean;
      data: { id: number; inputCostPer1M: number | null; outputCostPer1M: number | null };
    }>(`/api/integrations/${id}/ai-cost-rates`, rates);
    return { success: response.data.success, data: response.data.data };
  },

  // Per-source acknowledgment auto-reply template (#19/#20 — gap #3 FE).
  // Email-only on the BE side; non-email sources will reject with 400.
  updateAckReply: async (
    id: number,
    patch: {
      autoReplyEnabled: boolean;
      autoReplySubject?: string | null;
      autoReplyBody?: string | null;
    }
  ): Promise<
    ApiResponse<{
      id: number;
      autoReplyEnabled: boolean;
      autoReplySubject: string | null;
      autoReplyBody: string | null;
    }>
  > => {
    const response = await apiClient.patch<{
      success: boolean;
      data: {
        id: number;
        autoReplyEnabled: boolean;
        autoReplySubject: string | null;
        autoReplyBody: string | null;
      };
    }>(`/api/integrations/${id}/ack-reply`, patch);
    return { success: response.data.success, data: response.data.data };
  },

  /**
   * Makes the ticketing integration the default one, through the `/api/ticketing-systems`
   * set-default endpoint (the separate ticketing-systems service was removed as unused).
   */
  setDefaultTicketing: async (
    id: number,
    type: string = 'jira'
  ): Promise<
    ApiResponse<{
      id: number;
      name: string;
      departmentId: number | null;
      isDefault: boolean;
    }>
  > => {
    const response = await apiClient.post<{
      success: boolean;
      message: string;
      data: {
        id: number;
        name: string;
        departmentId: number | null;
        isDefault: boolean;
      };
    }>(`/api/ticketing-systems/${id}/set-default?type=${type}`);
    return {
      success: response.data.success,
      message: response.data.message,
      data: response.data.data,
    };
  },
};
