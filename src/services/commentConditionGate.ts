import { apiClient } from '@/lib/api-client';

const BASE = '/api/admin/platform/comment-condition-gate';

export type GateRunStatus = 'running' | 'passed' | 'failed' | 'error' | 'stale';

export type GateWrongItem = { id: string; lang: string; comment: string };
/** `count` is the true number; `items` is capped by the server, so it can be shorter. */
export type GateWrongGroup = { count: number; items: GateWrongItem[] };
/** The items a finished run got wrong. Absent on runs stored before the lists existed. */
export type GateWrong = {
  missed: GateWrongGroup;
  wronglyCut: GateWrongGroup;
  unreadable: GateWrongGroup;
};

/** A run's score on the held-out set (403 comments written apart from the test set). */
export type GateHeldout = {
  status: 'passed' | 'failed' | 'error';
  total?: number;
  caught?: number;
  wronglyCut?: number;
  errors?: number;
  wrong?: GateWrong;
};

/** One recorded test run of a model; shares are 0 to 1. */
export type GateRun = {
  provider: string;
  model: string;
  status: GateRunStatus;
  startedAt: string;
  finishedAt?: string;
  caught?: number;
  wronglyCut?: number;
  errors?: number;
  tokens?: number;
  /** Id lists; not the run-level `wronglyCut` share above. */
  wrong?: GateWrong;
  /** The prompt version the run measured; absent on runs stored before versions existed. */
  promptVersion?: string;
  heldout?: GateHeldout;
};

export type GateTrusted = {
  provider: string;
  model: string;
  by: number;
  at: string;
  /** Trust applies to this prompt version only; absent = stored before versions (not in use). */
  promptVersion?: string;
};

export type CommentConditionGateState = {
  trusted: GateTrusted[];
  runs: GateRun[];
  platformModel: { provider: string; model: string } | null;
  fixtureSize: number;
  /** 0 when the backend predates the held-out set. */
  heldoutSize: number;
  /** The prompt version the backend uses now; null when the backend predates versions. */
  promptVersion: string | null;
};

/** Tolerates a backend without the held-out fields (the FE can deploy first). */
const normalise = (data: CommentConditionGateState): CommentConditionGateState => ({
  ...data,
  heldoutSize: typeof data.heldoutSize === 'number' ? data.heldoutSize : 0,
  promptVersion: typeof data.promptVersion === 'string' ? data.promptVersion : null,
});

export const commentConditionGateKey = ['console', 'comment-condition-gate'] as const;

export const getCommentConditionGate = async (): Promise<CommentConditionGateState> => {
  const res = await apiClient.get<{ data: CommentConditionGateState }>(BASE);
  return normalise(res.data.data);
};

export const startCommentConditionRun = async (): Promise<void> => {
  await apiClient.post(`${BASE}/runs`, {});
};

export const setCommentConditionTrust = async (input: {
  provider: string;
  model: string;
  trusted: boolean;
}): Promise<CommentConditionGateState> => {
  const res = await apiClient.put<{ data: CommentConditionGateState }>(`${BASE}/trust`, input);
  return normalise(res.data.data);
};
