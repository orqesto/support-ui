import { apiClient } from '@/lib/api-client';
import { postOrGet } from '@/services/searchPost';
import { isRouteAbsent } from '@/lib/apiError';
import { KB_SET_ASIDE_REASONS, type KbSetAsideReason } from '@/features/kb/services/kbConsolidation.service';

/**
 * What Unhide did. `unsupported`: the backend has no unhide route yet (an older deployment) —
 * the entry was NOT changed, and the caller must not quietly approve it instead (D5).
 * `approved`: the state the backend restored, when it says; null when it did not.
 */
export type KbUnhideResult =
  | {
      outcome: 'unhidden';
      approved: boolean | null;
      /**
       * The entry's personal-data state after the unhide, as the edit response sends it: only the
       * fields the backend sent in a valid shape (an older backend sends none).
       */
      personalDataState?: Partial<
        Pick<KBEntry, 'personalData' | 'personalDataWaiting' | 'personalDataUnchecked'>
      >;
    }
  | { outcome: 'unsupported' };

/** The personal-data fields of an unhide answer that have a valid shape; the rest are left out. */
const unhidePersonalDataState = (
  data: Record<string, unknown>
): NonNullable<Extract<KbUnhideResult, { outcome: 'unhidden' }>['personalDataState']> => {
  const state: Partial<
    Pick<KBEntry, 'personalData' | 'personalDataWaiting' | 'personalDataUnchecked'>
  > = {};
  const { personalData: held, personalDataWaiting: waiting, personalDataUnchecked: unchecked } =
    data as {
      personalData?: { kinds?: unknown; checkedAt?: unknown } | null;
      personalDataWaiting?: unknown;
      personalDataUnchecked?: { held?: unknown; retryAt?: unknown } | null;
    };
  if (held === null) state.personalData = null;
  else if (Array.isArray(held?.kinds) && typeof held.checkedAt === 'string')
    state.personalData = { kinds: held.kinds as string[], checkedAt: held.checkedAt };
  if (typeof waiting === 'boolean') state.personalDataWaiting = waiting;
  if (unchecked === null) state.personalDataUnchecked = null;
  else if (
    typeof unchecked?.held === 'boolean' &&
    (unchecked.retryAt === null || typeof unchecked.retryAt === 'string')
  )
    state.personalDataUnchecked = { held: unchecked.held, retryAt: unchecked.retryAt };
  return state;
};

export type KbDecisionKind = 'approve_capture' | 'remove' | 'rewrite' | 'merge' | 'attach';
export type KbPendingDecision = {
  suggestionId: number;
  kind: KbDecisionKind;
  reasons: string[];
  canDecide: boolean;
  /** When the suggestion lapses (14 days after it was made); null/absent = it does not. */
  expiresAt?: string | null;
  /** An expired capture review that still waits: decide it through the ENTRY endpoints. */
  expired?: boolean;
};
const DECISION_KINDS: readonly KbDecisionKind[] = [
  'approve_capture',
  'remove',
  'rewrite',
  'merge',
  'attach',
];

/** A row's set-aside reason: absent ⇒ null; a reason this app does not know yet ⇒ 'other'. */
export const normaliseSetAsideReason = (value: unknown): KbSetAsideReason | null => {
  if (typeof value !== 'string') return null;
  return (KB_SET_ASIDE_REASONS as readonly string[]).includes(value)
    ? (value as KbSetAsideReason)
    : 'other';
};

/** BE one-list (proposal §8). Absent on an older backend ⇒ null: show no badge rather than guess. */
export const normalisePendingDecision = (value: unknown): KbPendingDecision | null => {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.suggestionId !== 'number' || !DECISION_KINDS.includes(raw.kind as KbDecisionKind))
    return null;
  return {
    suggestionId: raw.suggestionId,
    kind: raw.kind as KbDecisionKind,
    reasons: Array.isArray(raw.reasons)
      ? raw.reasons.filter((reason): reason is string => typeof reason === 'string')
      : [],
    canDecide: raw.canDecide === true,
    expiresAt: typeof raw.expiresAt === 'string' ? raw.expiresAt : null,
    ...(raw.expired === true ? { expired: true } : {}),
  };
};

/** How a change the system made by itself is undone (BE `autoChange.undo`). */
export type KbAutoUndo =
  | 'restore'
  | 'undo_clean'
  | 'release_hold'
  | 'unapprove_mined'
  | 'return_to_review';
const AUTO_UNDOS: readonly KbAutoUndo[] = [
  'restore',
  'undo_clean',
  'release_hold',
  'unapprove_mined',
  'return_to_review',
];
export type KbAutoChange = {
  action: 'remove' | 'hold' | 'cleanPersonalData' | 'approveMined' | 'approveCaptures';
  /** May be null: then the row shows no date. */
  at: string | null;
  confidence: number | null;
  undo: KbAutoUndo;
  suggestionId: number | null;
  /** The version-restore Undo of this change, when it has one. */
  undoVersion: number | null;
  /** `changed_after`: someone changed the entry after the approval, so the undo would be refused. */
  undoBlocked: 'changed_after' | null;
};
const AUTO_ACTIONS: readonly string[] = [
  'remove',
  'hold',
  'cleanPersonalData',
  'approveMined',
  'approveCaptures',
];

/** Absent on an older backend ⇒ null (no undo is offered); an undo this app cannot run ⇒ null. */
export const normaliseAutoChange = (value: unknown): KbAutoChange | null => {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  if (!AUTO_UNDOS.includes(raw.undo as KbAutoUndo) || !AUTO_ACTIONS.includes(raw.action as string))
    return null;
  return {
    action: raw.action as KbAutoChange['action'],
    at: typeof raw.at === 'string' ? raw.at : null,
    confidence: typeof raw.confidence === 'number' ? raw.confidence : null,
    undo: raw.undo as KbAutoUndo,
    suggestionId: typeof raw.suggestionId === 'number' ? raw.suggestionId : null,
    undoVersion: typeof raw.undoVersion === 'number' ? raw.undoVersion : null,
    undoBlocked: raw.undoBlocked === 'changed_after' ? 'changed_after' : null,
  };
};

export type KbListStatus =
  | 'approved'
  | 'pending'
  | 'hidden'
  | 'rejected'
  | 'needs_decision'
  | 'suggested_change'
  | 'set_aside'
  /** Removed by the nightly automatic removal and not restored (BE sends `filters.autoRemovedStatus`). */
  | 'auto_removed'
  /** Everything the system did by itself in the last 90 days (BE sends `filters.autoChangedStatus`). */
  | 'auto_changed'
  /** Deleted by a person in the last 90 days, restorable (BE sends `filters.deletedStatus`). */
  | 'deleted';

export type KBEntry = {
  id: number;
  type: 'qa_pair' | 'document' | 'manual_entry';
  title: string;
  content: string;
  category: string;
  departmentId: number | null;
  /**
   * The mailbox the entry was learned from; null = no mailbox (an uploaded document, a manual
   * entry). Such an entry's department is set by hand; a mailbox entry's is not (its mailbox's
   * departments decide where the AI uses it).
   * Optional: the list sends it, but the detail route of the deployed backend does not — absent
   * means "we cannot tell", never "no mailbox".
   */
  messageSourceId?: number | null;
  qualityScore: number;
  approved: boolean;
  /**
   * WHO approved, and WHEN (BE #373). On an approved entry `approvedBy: null` means the
   * entry cleared the auto-approve score and NO PERSON EVER LOOKED AT IT.
   *
   * Optional because the backend that sends them ships separately from this app: until it
   * is deployed the keys are ABSENT, which is not the same as `null`. Absent means "we
   * cannot tell"; null means "auto-approved". Rendering absent as auto-approved would be
   * asserting something the API never said. Read them through `approvalProvenance`.
   */
  approvedBy?: number | null;
  approvedAt?: string | null;
  hidden: boolean;
  /**
   * A reviewer REJECTED it (KB capture review). A rejected entry is also `hidden`; this adds
   * the date the backend's daily purge counts 90 days from. Optional for the same reason as
   * `approvedBy`: absent on a backend that predates it.
   */
  rejectedAt?: string | null;
  rejectedBy?: number | null;
  /**
   * A person DELETED it (soft delete, BE #1400): out of every answer, listed under Deleted with
   * who and when, restorable for 90 days. Absent on a backend that deletes for good.
   */
  deletedAt?: string | null;
  deletedBy?: number | null;
  deletedByName?: string | null;
  usageCount: number;
  createdAt: string;
  publicId?: string | null;
  /**
   * KB consolidation (#873). A CASE row (the merged entry) has `capturedVia: 'consolidation'`.
   * A merged ORIGINAL has `consolidatedInto` = the case id and `consolidation.state 'merged'`;
   * a detached one (its thread moved to another mailbox) has `state 'detached'`. All optional:
   * absent on a backend that predates the feature.
   */
  capturedVia?: string | null;
  /**
   * Its source (the mailbox, or a deleted KB) was removed: kept for the record, never used by the
   * AI — whatever `approved` / `hidden` say. Sent by the list and the detail route (BE b3636e13).
   */
  sourceDeleted?: boolean;
  /** Case rows only: may THIS viewer unmerge it (and so hide / reject / delete it)? */
  canUnmerge?: boolean;
  consolidatedInto?: number | null;
  consolidation?: {
    state: 'merged' | 'detached';
    caseId: number;
    casePublicId: string | null;
    caseExists: boolean;
  } | null;
  /**
   * The KB personal-data check found personal data in this entry's current text after it was
   * saved with no AI set up: held (hidden, not approved). Null/absent (an older backend) = none.
   */
  personalData?: { kinds: string[]; checkedAt: string } | null;
  /** Saved while no AI was set up and not checked for personal data yet (checked once AI is set up). */
  personalDataWaiting?: boolean;
  /**
   * The personal-data check could not run yet (the AI did not answer); retried at `retryAt`.
   * `held`: that check took it out of answers until a retry says clear — it comes back by itself
   * then. Not held: a person had hidden it, or it was not in answers. Null/absent = none.
   */
  personalDataUnchecked?: { held: boolean; retryAt: string | null } | null;
  /** The decision waiting on this entry (highest priority first); null/absent = none. */
  pendingDecision?: KbPendingDecision | null;
  /** What the system did to it by itself, and how to undo it; null/absent = nothing. */
  autoChange?: KbAutoChange | null;
  /** How many further decisions wait on it besides `pendingDecision`. */
  otherPendingDecisions?: number;
  /** Why the cases report leaves it out (the Set aside filter); null/absent = not set aside. */
  setAsideReason?: KbSetAsideReason | null;
  metadata?: Record<string, unknown>;
  typeData?: {
    documentContent?: string;
    attachmentId?: number;
    originalFilename?: string;
    fileType?: string;
    messageId?: number;
    [key: string]: unknown;
  };
};

export type PaginationMeta = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};

export type ApiResponse<T> = {
  success: boolean;
  data: T;
};

/**
 * The entry a search names by NUMBER ("KB-134", "#134", "134"), found by the server without the
 * view's status / type / source / finding filters but with the list's own visibility (department
 * scope; approved only for a non-reviewer). `inResults`: this view lists it (as its first row).
 * `status` is one of the four statuses every entry has exactly one of.
 */
export type KbIdMatch = {
  id: number;
  publicId: string | null;
  type: KBEntry['type'];
  status: 'approved' | 'pending' | 'hidden' | 'rejected';
  messageSourceId: number | null;
  inResults: boolean;
};
const ID_MATCH_TYPES: readonly KbIdMatch['type'][] = ['qa_pair', 'document', 'manual_entry'];
const ID_MATCH_STATUSES: readonly KbIdMatch['status'][] = [
  'approved',
  'pending',
  'hidden',
  'rejected',
];

/** A backend without the field (or with a value this app cannot read) ⇒ null: show no hint. */
export const normaliseIdMatch = (value: unknown): KbIdMatch | null => {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  if (
    typeof raw.id !== 'number' ||
    !ID_MATCH_TYPES.includes(raw.type as KbIdMatch['type']) ||
    !ID_MATCH_STATUSES.includes(raw.status as KbIdMatch['status']) ||
    typeof raw.inResults !== 'boolean'
  )
    return null;
  return {
    id: raw.id,
    publicId: typeof raw.publicId === 'string' ? raw.publicId : null,
    type: raw.type as KbIdMatch['type'],
    status: raw.status as KbIdMatch['status'],
    messageSourceId: typeof raw.messageSourceId === 'number' ? raw.messageSourceId : null,
    inResults: raw.inResults,
  };
};

/**
 * The merged case a search names by NUMBER when that case was since split up (hidden, rejected,
 * deleted or unmerged): its row is gone, so the list cannot show it — this says where its
 * entries went. `entries`: the ones this viewer may see (none left ⇒ empty).
 */
export type KbSplitCaseEntryStatus = 'approved' | 'pending' | 'hidden' | 'rejected' | 'deleted';
export type KbSplitCase = {
  publicId: string;
  caseId: number;
  /** ISO time it was split up; null when the backend does not know. */
  splitAt: string | null;
  /** What split it up ('hide' / 'reject' / 'delete' / 'unmerge'), when the backend says. */
  via: string | null;
  entries: { id: number; publicId: string | null; title: string; status: KbSplitCaseEntryStatus }[];
};
const SPLIT_CASE_STATUSES: readonly KbSplitCaseEntryStatus[] = [
  'approved',
  'pending',
  'hidden',
  'rejected',
  'deleted',
];

/** A backend without the field (or a value this app cannot read) ⇒ null: show no hint. */
export const normaliseSplitCase = (value: unknown): KbSplitCase | null => {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.publicId !== 'string' || !raw.publicId || typeof raw.caseId !== 'number')
    return null;
  const entries: KbSplitCase['entries'] = [];
  for (const item of Array.isArray(raw.entries) ? raw.entries : []) {
    if (!item || typeof item !== 'object') continue;
    const entry = item as Record<string, unknown>;
    if (typeof entry.id !== 'number') continue;
    // A status this app does not know (a newer backend) is not guessed: that entry is left out.
    const status = SPLIT_CASE_STATUSES.includes(entry.status as KbSplitCaseEntryStatus)
      ? (entry.status as KbSplitCaseEntryStatus)
      : null;
    if (!status) continue;
    entries.push({
      id: entry.id,
      publicId: typeof entry.publicId === 'string' && entry.publicId ? entry.publicId : null,
      title: typeof entry.title === 'string' ? entry.title : '',
      status,
    });
  }
  const splitAt =
    typeof raw.splitAt === 'string' && !Number.isNaN(new Date(raw.splitAt).getTime())
      ? raw.splitAt
      : null;
  return {
    publicId: raw.publicId,
    caseId: raw.caseId,
    splitAt,
    via: typeof raw.via === 'string' ? raw.via : null,
    entries,
  };
};

export type PaginatedResponse<T> = {
  success: boolean;
  data: {
    entries: T[];
    pagination: PaginationMeta;
    /** Absent on a backend that predates it; normalised to null by `kbService.getAll`. */
    idMatch?: KbIdMatch | null;
    /** Absent on a backend that predates it; normalised to null by `kbService.getAll`. */
    splitCase?: KbSplitCase | null;
    /** How a typed search was read (backend on the search engine); absent on an older one. */
    search?: { terms: string[]; asPhrase: boolean } | null;
    /**
     * What the server applied. `status` is NOT proof: every backend echoes the requested status,
     * and an older one returns the unfiltered list for a status it does not know.
     * `decisionStatuses` (normalised to a boolean) is true only on a backend that applies
     * needs_decision / suggested_change / set_aside.
     */
    filters?: {
      status?: string;
      decisionStatuses?: boolean;
      autoRemovedStatus?: boolean;
      /** Present on a backend that applies `status=auto_changed`. */
      autoChangedStatus?: boolean;
      /** Present on a backend whose delete is soft (restorable 90 days) and applies `status=deleted`. */
      deletedStatus?: boolean;
      /**
       * Set by `kbService.getAll`: did the server apply the requested status? A new status reads its
       * own capability flag (`decisionStatuses` / `autoRemovedStatus`); the four old ones always are.
       */
      statusApplied?: boolean;
    };
  };
};

/**
 * 'unreviewed' — approved by score alone; nobody vetted it.
 * 'reviewed'   — a person approved it (`approvedBy` carries their user id).
 * 'pending'    — not approved.
 * 'unknown'    — the backend did not send the fields (pre-#373 deployment). Say nothing
 *                rather than guess: an approved entry looks identical either way.
 */
export type ApprovalProvenance = 'reviewed' | 'unreviewed' | 'pending' | 'unknown';

export const approvalProvenance = (entry: {
  approved: boolean;
  approvedBy?: number | null;
}): ApprovalProvenance => {
  if (!entry.approved) return 'pending';
  // `in` rather than a truthiness check: `approvedBy: null` is a real answer from the API
  // and must not collapse into the same branch as a missing key.
  if (!('approvedBy' in entry) || entry.approvedBy === undefined) return 'unknown';
  return entry.approvedBy === null ? 'unreviewed' : 'reviewed';
};

/** The findings a list can be narrowed to: the six set-aside reasons (BE `KB_FINDINGS`). */
export type KbFinding =
  | 'raw_email'
  | 'awaiting_review'
  | 'customer_specific'
  | 'unclassified'
  | 'no_clear_language'
  | 'detached';
export const KB_FINDINGS: readonly KbFinding[] = [
  'raw_email',
  'awaiting_review',
  'customer_specific',
  'unclassified',
  'no_clear_language',
  'detached',
];

/**
 * The list's `messageSourceId` for a source filter value (MessageSourceFilter): 'all' ⇒ none,
 * 'none' ⇒ the entries from no mailbox, anything else ⇒ that source's id.
 */
export const kbSourceParam = (value: string): number | 'none' | undefined => {
  if (value === 'all') return undefined;
  return value === 'none' ? 'none' : Number(value);
};

export type KbExportSize = { count: number; cap: number; truncated: boolean };

const DECISION_STATUSES: readonly string[] = ['needs_decision', 'suggested_change', 'set_aside'];
const statusApplied = (
  status: string | undefined,
  filters:
    | {
        decisionStatuses?: boolean;
        autoRemovedStatus?: boolean;
        autoChangedStatus?: boolean;
        deletedStatus?: boolean;
      }
    | undefined
): boolean => {
  if (status === 'deleted') return filters?.deletedStatus === true;
  if (status === 'auto_removed') return filters?.autoRemovedStatus === true;
  if (status === 'auto_changed') return filters?.autoChangedStatus === true;
  if (status && DECISION_STATUSES.includes(status)) return filters?.decisionStatuses === true;
  return true;
};

export const kbService = {
  getAll: async (params?: {
    type?: string;
    page?: number;
    limit?: number;
    search?: string;
    /** The effective status; the page sends 'all' too (the export then matches the list). */
    status?: KbListStatus | 'all';
    /** A mailbox id, or 'none' for the entries that come from no mailbox. */
    messageSourceId?: number | 'none';
    /** Only the entries behind one finding of the KB cases report (needs `departmentId`). */
    finding?: KbFinding;
    departmentId?: number;
  }) => {
    // The filters, the typed search among them, go in a POST body (searchPost.ts); a finding
    // link keeps `finding` in the query string, where the backend reads it.
    const filters: Record<string, string | number> = {};
    if (params?.type) filters.type = params.type;
    if (params?.page) filters.page = params.page;
    if (params?.limit) filters.limit = params.limit;
    if (params?.search) filters.search = params.search;
    if (params?.status) filters.status = params.status;
    if (params?.messageSourceId) filters.messageSourceId = String(params.messageSourceId);
    const findingParams = new URLSearchParams();
    if (params?.finding && params.departmentId) {
      findingParams.set('finding', params.finding);
      findingParams.set('departmentId', params.departmentId.toString());
    }
    const findingQuery = findingParams.toString();
    const body = await postOrGet(
      'kb-entries',
      () =>
        apiClient.post<PaginatedResponse<KBEntry>>(
          `/api/knowledge-base/entries/search${findingQuery ? `?${findingQuery}` : ''}`,
          filters,
          { readOnly: true }
        ),
      () => {
        const queryParams = new URLSearchParams(findingParams);
        for (const [key, value] of Object.entries(filters)) queryParams.set(key, String(value));
        const queryString = queryParams.toString();
        return apiClient.get<PaginatedResponse<KBEntry>>(
          `/api/knowledge-base/entries${queryString ? `?${queryString}` : ''}`
        );
      }
    );
    if (!Array.isArray(body?.data?.entries)) return body;
    return {
      ...body,
      data: {
        ...body.data,
        entries: body.data.entries.map((entry) => ({
          ...entry,
          pendingDecision: normalisePendingDecision(entry.pendingDecision),
          autoChange: normaliseAutoChange(entry.autoChange),
          otherPendingDecisions:
            typeof entry.otherPendingDecisions === 'number' ? entry.otherPendingDecisions : 0,
          setAsideReason: normaliseSetAsideReason(entry.setAsideReason),
        })),
        idMatch: normaliseIdMatch(body.data.idMatch),
        splitCase: normaliseSplitCase(body.data.splitCase),
        filters: {
          ...body.data.filters,
          decisionStatuses: body.data.filters?.decisionStatuses === true,
          autoRemovedStatus: body.data.filters?.autoRemovedStatus === true,
          autoChangedStatus: body.data.filters?.autoChangedStatus === true,
          deletedStatus: body.data.filters?.deletedStatus === true,
          statusApplied: statusApplied(params?.status, body.data.filters),
        },
      },
    };
  },

  getById: async (id: number) => {
    const response = await apiClient.get<ApiResponse<KBEntry>>(`/api/knowledge-base/entries/${id}`);
    return response.data;
  },

  approve: async (id: number) => {
    const response = await apiClient.patch<ApiResponse<null>>(
      `/api/knowledge-base/entries/${id}/approve`
    );
    return response.data;
  },

  /** A reviewer's "no": hidden now, deleted by the backend 90 days later unless re-approved. */
  reject: async (id: number) => {
    const response = await apiClient.patch<
      ApiResponse<{
        id: number;
        rejectedAt?: string;
        unmerged?: boolean;
        restored?: number;
        restoredEntries?: unknown;
      }>
    >(`/api/knowledge-base/entries/${id}/reject`);
    return response.data;
  },

  hide: async (id: number) => {
    // On a CASE row this is an Unmerge and answers `{ unmerged: true, restored }`.
    const response = await apiClient.patch<
      ApiResponse<{ unmerged?: boolean; restored?: number; restoredEntries?: unknown } | null>
    >(`/api/knowledge-base/entries/${id}/hide`);
    return response.data;
  },

  /**
   * Show a hidden entry again WITHOUT approving it: the backend restores what hiding recorded
   * (approved stays approved, pending stays pending; hidden before that record existed ⇒ pending).
   */
  unhide: async (id: number): Promise<KbUnhideResult> => {
    try {
      const response = await apiClient.patch<ApiResponse<Record<string, unknown> | null>>(
        `/api/knowledge-base/entries/${id}/unhide`
      );
      const data = response.data?.data ?? {};
      const { approved } = data;
      return {
        outcome: 'unhidden',
        approved: typeof approved === 'boolean' ? approved : null,
        personalDataState: unhidePersonalDataState(data),
      };
    } catch (err) {
      if (isRouteAbsent(err)) return { outcome: 'unsupported' };
      throw err;
    }
  },

  /**
   * For a Q&A entry send `question` + `answer`: they are what AI drafts read (`content` is only
   * the searchable copy, and a content edit that loses its "Question:"/"Answer:" parts is 400).
   */
  update: async (
    id: number,
    data: {
      title?: string;
      content?: string;
      category?: string;
      question?: string;
      answer?: string;
      /** Source-less entries only — refused on a mailbox entry (400). */
      departmentId?: number;
    }
  ) => {
    const response = await apiClient.patch<ApiResponse<KBEntry>>(
      `/api/knowledge-base/entries/${id}`,
      data
    );
    return response.data;
  },

  /**
   * Restore an entry or document a person deleted (soft delete, BE #1400): back as it was before
   * the delete. 403 outside the caller's teams; 404 when it is not deleted (any more).
   */
  restoreDeleted: async (id: number) => {
    const response = await apiClient.post<ApiResponse<{ id: number; restored: true }>>(
      `/api/knowledge-base/entries/${id}/restore`
    );
    return response.data;
  },

  delete: async (id: number) => {
    const response = await apiClient.delete<
      ApiResponse<{ unmerged?: boolean; restored?: number; restoredEntries?: unknown } | null>
    >(`/api/knowledge-base/entries/${id}`);
    return response.data;
  },

  /**
   * Re-mine an existing channel's already-ingested history for Q&A pairs.
   *
   * Fire-and-forget on the server: it returns 200 the moment the work is *scheduled*, so a
   * success here means "accepted", never "finished" or even "will succeed". Progress shows
   * up via the KB progress endpoints; the caller should say "started", not "done".
   *
   * Only re-reads history the channel already pulled — it does not fetch older mail from
   * the provider, and it only considers conversations before the source's `kbMarkedAt`
   * cutoff (spec §2a / Addendum A.8). So this is for picking up extraction improvements on
   * existing data, not for importing more of it.
   */
  reprocessSource: async (messageSourceId: number) => {
    const response = await apiClient.post<
      // `paused`/`resumesAt`: today's KB token limit is spent — the mine starts after the reset.
      // Absent from an older backend.
      ApiResponse<{ messageSourceId: number; paused?: boolean; resumesAt?: string }>
    >('/api/knowledge-base/process-source', { messageSourceId });
    return response.data;
  },

  /**
   * What mining this source costs before it starts: conversations to mine, measured tokens per
   * conversation (null until measured), and days at the daily KB limit. 404 on an older
   * backend — callers treat any failure as "no forecast", never as zero.
   */
  getMiningForecast: async (messageSourceId: number) => {
    const response = await apiClient.get<ApiResponse<KbMiningForecast>>(
      `/api/knowledge-base/sources/${encodeURIComponent(String(messageSourceId))}/mining-forecast`
    );
    return response.data.data;
  },
};

export interface KbMiningForecast {
  /**
   * The source's own backlog: `noCutoff` (a mailbox without a KB cutoff mines nothing until one
   * is set) and `threadsInScope` (what a mine walks). Optional: absent from an older backend.
   */
  sources?: Array<{
    sourceId: number;
    name?: string;
    threadsInScope: number;
    threadsToMine: number;
    noCutoff: boolean;
  }>;
  /**
   * True: this workspace is STOPPED at its KB limit (mining pauses, resumes after the reset).
   * False: own key, limits only measured — nothing pauses. Always sent: the backend from before the
   * limits has no forecast route (404).
   */
  enforced: boolean;
  /**
   * True: this workspace's AI settings or (BE R15) the platform limit settings could not be read
   * — or (BE R17) a fresh read of them succeeded but disagreed with the cached answer the gate
   * acts on — so `enforced` is the gate's fallback answer and whether mining pauses at the limit
   * is unknown. Absent (older backend) ⇒ false.
   */
  enforcementLookupFailed?: boolean;
  /**
   * BE R17: the saved limit settings could not be read — `limit` and `daysAtLimit` are the
   * fallback default, not this workspace's saved limit. Absent from an older backend.
   */
  settingsLookupFailed?: boolean;
  threadsToMine: number;
  tokensPerThread: {
    value: number;
    tokensPerCall?: number;
    callsPerThread?: number;
    callsMeasured?: number;
    windowDays: number;
    /** Legacy: an older backend sent this instead of the per-call fields. */
    threadsMeasured?: number;
  } | null;
  estimatedTokens: number | null;
  daysAtLimit: number | null;
  limit: { limit: number; source: string };
  spentToday: number;
  /**
   * KB image checks are told apart only since the token-limit split. `coversWindow: false` ⇒ the
   * cost per conversation leaves out image checks before `firstRecordedAt`. Absent from an older
   * backend.
   */
  imageChecks?: { firstRecordedAt: string | null; coversWindow: boolean };
}
