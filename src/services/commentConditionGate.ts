import { apiClient } from '@/lib/api-client';

const BASE = '/api/admin/platform/comment-condition-gate';

export type GateRunStatus = 'running' | 'passed' | 'failed' | 'error' | 'stale';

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
};

export type GateTrusted = { provider: string; model: string; by: number; at: string };

export type CommentConditionGateState = {
  trusted: GateTrusted[];
  runs: GateRun[];
  platformModel: { provider: string; model: string } | null;
  fixtureSize: number;
};

export const commentConditionGateKey = ['console', 'comment-condition-gate'] as const;

export const getCommentConditionGate = async (): Promise<CommentConditionGateState> => {
  const res = await apiClient.get<{ data: CommentConditionGateState }>(BASE);
  return res.data.data;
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
  return res.data.data;
};
