import { apiClient } from '@/lib/api-client';

/** A trusted-model gate: the comment-condition judge, the guided-note split, the Cc-only re-check, or the team + category pick. */
export type GateKind = 'comment_condition' | 'note_split' | 'cc_recheck' | 'team_category_pick';

/** The comment-condition routes stay as they were; every other kind uses `model-gates/:kind`. */
const baseOf = (kind: GateKind): string =>
  kind === 'comment_condition'
    ? '/api/admin/platform/comment-condition-gate'
    : `/api/admin/platform/model-gates/${kind}`;

export type GateRunStatus = 'running' | 'passed' | 'failed' | 'error' | 'stale';

export type GateWrongItem = { id: string; lang: string; comment: string };
/** `count` is the true number; `items` is capped by the server, so it can be shorter. */
export type GateWrongGroup = { count: number; items: GateWrongItem[] };
/** The items a finished run got wrong. Absent on runs stored before the lists existed. */
export type GateWrong = {
  missed: GateWrongGroup;
  wronglyCut: GateWrongGroup;
  unreadable: GateWrongGroup;
  /** Say parts the model cut: only the note-split gate writes it, a list apart from `wronglyCut`. */
  sayCut?: GateWrongGroup;
};

/** A run's score on the held-out set (403 comments written apart from the test set). */
export type GateHeldout = {
  status: 'passed' | 'failed' | 'error';
  total?: number;
  caught?: number;
  wronglyCut?: number;
  /** Share of labelled say parts kept as say (note-split gate only). */
  sayKept?: number;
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
  /** Share of labelled say parts kept as say (note-split gate only). */
  sayKept?: number;
  /** Share of emails whose team was right (team + category pick gate only; absent on other kinds and older runs). */
  teamAccuracy?: number;
  errors?: number;
  tokens?: number;
  /** Id lists; not the run-level `wronglyCut` share above. */
  wrong?: GateWrong;
  /** The prompt version the run measured; absent on runs stored before versions existed. */
  promptVersion?: string;
  heldout?: GateHeldout;
};

/** Why the backend no longer uses a stored trust entry. */
export type GateNotInUseReason =
  | 'no_recorded_effort'
  | 'effort_changed'
  | 'old_prompt'
  | 'read_failed';

export type GateTrusted = {
  provider: string;
  model: string;
  by: number;
  at: string;
  /** Trust applies to this prompt version only; absent = stored before versions (not in use). */
  promptVersion?: string;
  /**
   * false = stored, but the gate does NOT trust it right now (it fails closed); absent from an
   * older backend, which keeps the entry read as trusted.
   */
  inUse?: boolean;
  /** Why an entry with `inUse: false` is not in use; a value this FE does not know shows no reason. */
  notInUseReason?: GateNotInUseReason;
  /**
   * comment_condition only: live counts of this model's judge calls on its prompt version since it
   * was last switched on (judged = condition + noCondition + noAnswer; refused = calls not sent
   * because the AI budget refused their spend claim or the claim failed; absent from an older
   * backend). Absent when the counts cannot be read.
   */
  decisions?: {
    judged: number;
    condition: number;
    noCondition: number;
    noAnswer: number;
    refused?: number;
  };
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
/** The query key of one kind; the comment-condition key is the one it always was. */
export const gateKey = (kind: GateKind = 'comment_condition') =>
  kind === 'comment_condition'
    ? commentConditionGateKey
    : (['console', 'model-gate', kind] as const);

export const getGate = async (
  kind: GateKind = 'comment_condition'
): Promise<CommentConditionGateState> => {
  const res = await apiClient.get<{ data: CommentConditionGateState }>(baseOf(kind));
  return normalise(res.data.data);
};

export const startGateRun = async (kind: GateKind = 'comment_condition'): Promise<void> => {
  await apiClient.post(`${baseOf(kind)}/runs`, {});
};

export const setGateTrust = async (
  kind: GateKind,
  input: { provider: string; model: string; trusted: boolean }
): Promise<CommentConditionGateState> => {
  const res = await apiClient.put<{ data: CommentConditionGateState }>(
    `${baseOf(kind)}/trust`,
    input
  );
  return normalise(res.data.data);
};
