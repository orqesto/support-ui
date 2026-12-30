import { apiClient } from '@/lib/api-client';
import { API_BASE_URL } from '@/lib/config';

/** Console → Maintenance › Load test (`/api/system/maintenance/load-test`), global admins only. */

export type RunStatus = 'running' | 'done' | 'failed' | 'stopped' | 'interrupted';
export type Scale = 'trial' | 'full';
export const LOAD_TOOLS = ['live', 'import', 'sampler'] as const;
export type LoadTool = (typeof LOAD_TOOLS)[number];

type RunEnd = {
  status: RunStatus;
  startedAt: string;
  endedAt: string | null;
  error: string | null;
};
export type LoadTestJob = RunEnd & {
  kind: 'create' | 'remove';
  scale: Scale | null;
  log: string[];
  progress: {
    slug: string;
    workspace: number;
    workspaces: number;
    step: string;
    done: number;
    total: number;
    stepStartedAt: string;
  } | null;
  waiting: { for: 'queue'; since: string; jobs: number; more: boolean } | { for: 'lock' } | null;
};
export type ToolRun = RunEnd & {
  log: string[];
  settings: Record<string, string | number>;
  endsAt: string | null;
  progress: { done: number; total: number } | null;
};
export type DocumentCheck = RunEnd & { total: number; left: number; held: number };

/** For each button the reason it is off; null = it may start. */
export type LoadTestRefusals = Record<
  | 'createTrial'
  | 'createFull'
  | 'continue'
  | 'remove'
  | 'removeAnyway'
  | 'mockStart'
  | 'mockStop'
  | 'documentCheck'
  | 'live'
  | 'liveAnyway'
  | 'import'
  | 'importAnyway'
  | 'sampler'
  | 'sessions'
  | 'sessionsRevoke',
  string | null
>;

export type LoadTestCardState = {
  /** Why this deployment may run none of it. */
  refusal: string | null;
  /** Null: the worker process does not answer. */
  owner: {
    split: boolean;
    cores: number | null;
    memoryMb: number | null;
    memoryLimitMb: number | null;
  } | null;
  /** Null: the database did not answer in time. */
  workspaces: Array<{ id: number; slug: string }> | null;
  queue: { jobs: number; more: boolean };
  mockAnswers: boolean;
  state: {
    data: { scale: Scale | null; phase: 'creating' | 'complete' | 'removing' } | null;
    job: LoadTestJob | null;
    mock: { status: 'stopped' | 'starting' | 'running' | 'failed'; error: string | null };
    documentCheck: DocumentCheck | null;
    tools: Record<LoadTool, ToolRun | null>;
    sessions: {
      status: 'none' | 'working' | 'ready' | 'failed';
      agents: number;
      expiresAt: string | null;
      error: string | null;
    };
  };
  refusals: LoadTestRefusals | null;
  results: LoadTool[];
  /** The sessions file is there; the server gives it once. */
  sessionsFile: boolean;
};

export type LoadTestAction =
  | { action: 'create'; scale: Scale; siteAddress: string }
  | { action: 'continue' | 'remove'; siteAddress: string }
  | { action: 'remove-anyway' | 'mock-start' | 'mock-stop' | 'document-check' | 'sessions-revoke' }
  | { action: 'stop'; what: 'job' | 'document-check' | LoadTool }
  | { action: 'live'; perMinute: number; minutes: number; startAnyway?: boolean }
  | { action: 'import'; workspace: string; messages: number; startAnyway?: boolean }
  | { action: 'sampler'; minutes: number }
  | { action: 'sessions'; base: string };

const ROUTE = '/api/system/maintenance/load-test';
type Envelope = { data?: unknown };

/** Null when the answer is not the card (a backend from before it). */
const cardOf = (raw: unknown): LoadTestCardState | null => {
  const card = raw as Partial<LoadTestCardState> | null | undefined;
  return card && typeof card === 'object' && card.state?.tools ? (card as LoadTestCardState) : null;
};

/** The address the browser reaches the API at: what the load runner must use too. */
export const apiAddress = (): string => API_BASE_URL || window.location.origin;

/** A download is asked for as text, so its error body arrives as text too. */
const withReadableError = (error: unknown): unknown => {
  const failed = error as { data?: unknown } | null;
  if (failed && typeof failed.data === 'string') {
    try {
      failed.data = JSON.parse(failed.data);
    } catch {
      // Not JSON: left as it was.
    }
  }
  return error;
};

/** The object URL lives a moment after the click: revoking at once cancels some downloads. */
const REVOKE_AFTER_MS = 1000;
const saveFile = (name: string, content: string, type: string): void => {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), REVOKE_AFTER_MS);
};

export const loadTestService = {
  get: async (): Promise<LoadTestCardState | null> =>
    cardOf((await apiClient.get<Envelope>(ROUTE)).data?.data),

  /** Answers the card as it is after the request. */
  run: async (request: LoadTestAction): Promise<LoadTestCardState | null> =>
    cardOf((await apiClient.post<Envelope>(`${ROUTE}/actions`, request)).data?.data),

  downloadResult: async (tool: LoadTool): Promise<void> => {
    try {
      const { data } = await apiClient.get<string>(`${ROUTE}/results/${tool}`, {
        responseType: 'text',
      });
      saveFile(`load-test-${tool}.jsonl`, data, 'application/x-ndjson');
    } catch (error) {
      throw withReadableError(error);
    }
  },

  /** Once: the server deletes the file when it is taken. */
  downloadSessions: async (): Promise<void> => {
    try {
      const { data } = await apiClient.post<string>(`${ROUTE}/sessions-file`, undefined, {
        responseType: 'text',
      });
      saveFile('load-test-sessions.json', data, 'application/json');
    } catch (error) {
      throw withReadableError(error);
    }
  },
};
