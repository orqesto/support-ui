import { apiClient } from '@/lib/api-client';
import { getErrorBody, getErrorStatus } from '@/lib/errorMessages';
import type { Department } from '@/types';

/**
 * Teams builder calls (presets, library, rules summary, roles). Response shapes follow the
 * backend routes in `departmentRoutes.ts`; every reader is defensive so a missing field reads
 * as 0 / [] / null and never throws.
 */

export const TEAM_ROLES = [
  'generalRules',
  'billingExtraction',
  'receivesPromotional',
  'analysisPreferred',
  'intentRouted',
] as const;
export type TeamRole = (typeof TEAM_ROLES)[number];

/** The roles a team holds (true flags only), in `TEAM_ROLES` order. */
export const rolesOf = (team: Department): TeamRole[] =>
  TEAM_ROLES.filter((role) => team[role] === true);

export type PresetRef = { scope: 'platform' | 'workspace'; id: number };

export type PresetView = {
  scope: 'platform' | 'workspace';
  id: number;
  key: string;
  name: string;
  description: string;
  roles: TeamRole[];
  /** Items an apply would copy. */
  itemCount: number;
  /** `itemCount` per flow. */
  flowCounts: Record<string, number>;
  source: 'builtin' | 'admin' | 'workspace';
  /** Library items archived since; an apply leaves them out. */
  retiredCount: number;
};

/** One rule a preset would copy, as its preview lists it. */
export type PresetRule = {
  flow: string;
  name: string;
  description: string;
  preview: string | null;
  /** The rule is written for the whole workspace, not for the team. */
  workspaceWide: boolean;
};

/** What applying a preset would copy. `retired`/`missing`: items an apply leaves out. */
export type PresetPreview = { items: PresetRule[]; retired: number; missing: number };

/**
 * The create answered 2xx but without the team: it most likely exists. The page must not say it
 * could not be created, or a retry makes a second team.
 */
export class TeamNotReturnedError extends Error {
  constructor() {
    super('The team was not returned');
    this.name = 'TeamNotReturnedError';
  }
}

export type ApplyFailure = { name: string; flow: string; code: string };
export type ApplyFailureCode =
  | 'MISSING_ITEM'
  | 'CAPABILITY_ITEM'
  | 'WORKSPACE_WIDE_ITEM'
  | 'EMBEDDING_UNAVAILABLE'
  | 'UNSAFE_PATTERN'
  | 'NOT_IN_EFFECT'
  | 'VALIDATION_ERROR'
  | 'WRITE_FAILED';

export type ApplyResult = {
  inserted: number;
  alreadyPresent: number;
  retired: number;
  failed: ApplyFailure[];
  rolesSet: TeamRole[];
  previousHolders: { role: TeamRole; teamId: number }[];
};

export type HeldRole = { role: TeamRole; teamId: number; teamName: string };

/** A 409 `ROLES_HELD`: the preset would move roles other teams hold. Nothing was changed. */
export class RolesHeldError extends Error {
  heldRoles: HeldRole[];
  constructor(heldRoles: HeldRole[], message = 'Some roles are held by other teams.') {
    super(message);
    this.name = 'RolesHeldError';
    this.heldRoles = heldRoles;
  }
}

export type CreateFromPresetResult = {
  team: Department;
  apply: ApplyResult | { error: string; heldRoles?: HeldRole[] };
  notice: string | null;
  warnings: string[];
};

export type WorkspaceLibraryItem = {
  id: number;
  flow: string;
  name: string;
  description: string;
  purposeGroup: string | null;
  preview: string | null;
};

/** A mailbox as the team screens show it. `enabled: false` = its mail is not read now. */
export type MailboxOption = {
  id: number;
  label: string;
  enabled: boolean;
  /** Teams that take its mail today. */
  activeTeams: number;
};

/** When the AI may choose a team for real mail here. */
export type AiChoice = { atSave: boolean; waitingMail: boolean; aiAvailable: boolean };

/** A mailbox as one saved team sees it. `autoReplyEnabled`: null = not linked, or not said. */
export type TeamMailbox = MailboxOption & { linked: boolean; autoReplyEnabled: boolean | null };
export type TeamMailboxList = { mailboxes: TeamMailbox[]; aiChoice: AiChoice | null };

/** `aiChoice` null = not said. */
export type MailboxList = { mailboxes: MailboxOption[]; aiChoice: AiChoice | null };

/** A team being written. `teamId` = a saved team being edited. */
export type TeamDraft = {
  teamId?: number;
  name: string;
  description: string;
  exampleMessages: string[];
};

export type TryEmailInput = {
  messageSourceId: number;
  subject: string;
  text: string;
  draft?: TeamDraft;
};

/** `team` null = the email would wait in Needs routing. */
export type TryEmailResult = {
  team: { id: number | null; name: string; isDraft: boolean } | null;
  /** Can be false with a team: a likely one, not a clear match. */
  sure: boolean;
  /** `rules` = without AI: also similar mail and the only team of the mailbox. */
  decidedBy: 'rules' | 'ai' | 'none';
  aiState: 'used' | 'off' | 'limit' | 'failed' | 'not_needed';
  /** The switch for choosing by AI when new email arrives (there are others); null = not said. */
  aiAtSaveOn: boolean | null;
  /** False: the mailbox has too many teams, so the AI was not offered the draft. */
  draftOffered: boolean;
};

export type TeamRuleSummary = {
  flow: string;
  total: number;
  /** null for a flow with no on/off (categories, sla). */
  active: number | null;
  /** null for a flow that records no fires. */
  neverFired: number | null;
};

export type TeamRuleRow = {
  id: number;
  label: string;
  active: boolean | null;
  matchCount: number | null;
  lastMatchedAt: string | null;
  createdAt: string | null;
};

export type SkippedRule = { flow: string; name: string; reason: string };

// ── normalisers ─────────────────────────────────────────────────────────────────────────────────

const objectOf = (raw: unknown): Record<string, unknown> =>
  raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};

/** The `data` of `{ success, data }`, or the body itself when it is not wrapped. */
const unwrap = (body: unknown): unknown => {
  const obj = objectOf(body);
  return 'success' in obj && 'data' in obj ? obj.data : body;
};

const numberOf = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : 0;
const numberOrNull = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;
const stringOf = (value: unknown): string => (typeof value === 'string' ? value : '');
const stringOrNull = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

const numbersOf = (raw: unknown): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const [key, value] of Object.entries(objectOf(raw))) {
    if (typeof value === 'number' && Number.isFinite(value)) out[key] = value;
  }
  return out;
};

const isRole = (value: unknown): value is TeamRole =>
  typeof value === 'string' && (TEAM_ROLES as readonly string[]).includes(value);
const rolesList = (raw: unknown): TeamRole[] => listOf(raw).filter(isRole);

const heldRolesOf = (raw: unknown): HeldRole[] =>
  listOf(raw).flatMap((entry) => {
    const one = objectOf(entry);
    return isRole(one.role)
      ? [{ role: one.role, teamId: numberOf(one.teamId), teamName: stringOf(one.teamName) }]
      : [];
  });

const normaliseApply = (raw: unknown): ApplyResult => {
  const body = objectOf(raw);
  return {
    inserted: numberOf(body.inserted),
    alreadyPresent: numberOf(body.alreadyPresent),
    retired: numberOf(body.retired),
    failed: listOf(body.failed).map((entry) => {
      const one = objectOf(entry);
      return { name: stringOf(one.name), flow: stringOf(one.flow), code: stringOf(one.code) };
    }),
    rolesSet: rolesList(body.rolesSet),
    previousHolders: listOf(body.previousHolders).flatMap((entry) => {
      const one = objectOf(entry);
      return isRole(one.role) ? [{ role: one.role, teamId: numberOf(one.teamId) }] : [];
    }),
  };
};

const normalisePreset = (raw: unknown): PresetView | null => {
  const body = objectOf(raw);
  if (typeof body.id !== 'number') return null;
  const source = body.source === 'builtin' || body.source === 'admin' ? body.source : 'workspace';
  return {
    scope: body.scope === 'platform' ? 'platform' : 'workspace',
    id: body.id,
    key: stringOf(body.key),
    name: stringOf(body.name),
    description: stringOf(body.description),
    roles: rolesList(body.roles),
    itemCount: numberOf(body.itemCount),
    flowCounts: numbersOf(body.flowCounts),
    source,
    retiredCount: numberOf(body.retiredCount),
  };
};

const emptyPreset = (): PresetView => ({
  scope: 'workspace',
  id: 0,
  key: '',
  name: '',
  description: '',
  roles: [],
  itemCount: 0,
  flowCounts: {},
  source: 'workspace',
  retiredCount: 0,
});

const normaliseLibraryItem = (raw: unknown): WorkspaceLibraryItem | null => {
  const body = objectOf(raw);
  if (typeof body.id !== 'number') return null;
  return {
    id: body.id,
    flow: stringOf(body.flow),
    name: stringOf(body.name),
    description: stringOf(body.description),
    purposeGroup: stringOrNull(body.purposeGroup),
    preview: stringOrNull(body.preview),
  };
};

const normalisePresetRule = (raw: unknown): PresetRule | null => {
  const body = objectOf(raw);
  if (typeof body.name !== 'string' || typeof body.flow !== 'string') return null;
  return {
    flow: body.flow,
    name: body.name,
    description: stringOf(body.description),
    preview: stringOrNull(body.preview),
    workspaceWide: body.workspaceWide === true,
  };
};

const normaliseRuleRow = (raw: unknown): TeamRuleRow | null => {
  const body = objectOf(raw);
  if (typeof body.id !== 'number') return null;
  return {
    id: body.id,
    label: stringOf(body.label),
    active: typeof body.active === 'boolean' ? body.active : null,
    matchCount: numberOrNull(body.matchCount),
    lastMatchedAt: stringOrNull(body.lastMatchedAt),
    createdAt: stringOrNull(body.createdAt),
  };
};

const normaliseAiChoice = (raw: unknown): AiChoice | null => {
  const { atSave, waitingMail, aiAvailable } = objectOf(raw);
  return typeof atSave === 'boolean' &&
    typeof waitingMail === 'boolean' &&
    typeof aiAvailable === 'boolean'
    ? { atSave, waitingMail, aiAvailable }
    : null;
};

const TRY_DECIDED_BY = ['rules', 'ai', 'none'] as const;
const TRY_AI_STATES = ['used', 'off', 'limit', 'failed', 'not_needed'] as const;
const oneOf = <T extends string>(values: readonly T[], raw: unknown): T | undefined =>
  values.find((value) => value === raw);

/** Throws when the answer says nothing usable: a guess would read as "waits in Needs routing". */
const normaliseTry = (raw: unknown): TryEmailResult => {
  const body = objectOf(raw);
  const decidedBy = oneOf(TRY_DECIDED_BY, body.decidedBy);
  const aiState = oneOf(TRY_AI_STATES, body.aiState);
  if (!decidedBy || !aiState) throw new Error('The answer could not be read');
  const team = objectOf(body.team);
  return {
    team:
      typeof team.name === 'string'
        ? { id: numberOrNull(team.id), name: team.name, isDraft: team.isDraft === true }
        : null,
    sure: body.sure === true,
    decidedBy,
    aiState,
    aiAtSaveOn: typeof body.aiAtSaveOn === 'boolean' ? body.aiAtSaveOn : null,
    draftOffered: body.draftOffered !== false,
  };
};

const notNull = <T>(value: T | null): value is T => value !== null;

/** Only the params that are set, so the request carries no `undefined` keys. */
const paramsOf = (params: Record<string, string | number | undefined>) =>
  Object.fromEntries(Object.entries(params).filter(([, value]) => value !== undefined));

/** A 409 `ROLES_HELD` becomes a `RolesHeldError`; any other error comes back unchanged. */
const rolesHeldOrSame = (err: unknown): unknown => {
  const body = getErrorBody(err);
  if (getErrorStatus(err) === 409 && body?.code === 'ROLES_HELD') {
    return new RolesHeldError(
      heldRolesOf((body as { heldRoles?: unknown }).heldRoles),
      typeof body.error === 'string' ? body.error : undefined
    );
  }
  return err;
};

/** Throws when the answer has no list: that must not read as "no mailbox". */
const readMailboxes = (data: unknown) => {
  const body = objectOf(unwrap(data));
  if (!Array.isArray(body.mailboxes)) throw new Error('The mailboxes could not be read');
  const entries = body.mailboxes.flatMap((entry: unknown) => {
    const raw = objectOf(entry);
    if (typeof raw.id !== 'number') return [];
    const option: MailboxOption = {
      id: raw.id,
      label: stringOf(raw.address) || stringOf(raw.name),
      enabled: raw.enabled !== false,
      activeTeams: numberOf(raw.otherActiveTeams),
    };
    return [{ option, raw }];
  });
  return { entries, aiChoice: normaliseAiChoice(body.aiTeamChoiceOn) };
};

export const teamBuilderService = {
  listPresets: async (): Promise<PresetView[]> => {
    const response = await apiClient.get<unknown>('/api/departments/presets');
    return listOf(unwrap(response.data)).map(normalisePreset).filter(notNull);
  },

  /** The rules an apply of the preset would copy. Reads only. */
  previewPreset: async (ref: PresetRef): Promise<PresetPreview> => {
    const response = await apiClient.get<unknown>(
      `/api/departments/presets/${ref.scope}/${ref.id}/items`
    );
    const body = objectOf(unwrap(response.data));
    return {
      items: listOf(body.items).map(normalisePresetRule).filter(notNull),
      retired: numberOf(body.retired),
      missing: numberOf(body.missing),
    };
  },

  createFromPreset: async (input: {
    preset: PresetRef;
    name: string;
    description?: string;
    exampleMessages?: string[];
    sourceLinks?: { messageSourceId: number }[];
    color?: string;
    moveRoles?: boolean;
  }): Promise<CreateFromPresetResult> => {
    let response;
    try {
      response = await apiClient.post<unknown>('/api/departments/from-preset', input);
    } catch (err) {
      throw rolesHeldOrSame(err);
    }
    const body = objectOf(unwrap(response.data));
    const rawApply = objectOf(body.apply);
    // A 201 can still carry a refusal: the team exists, the apply did not run.
    const apply =
      typeof rawApply.error === 'string'
        ? {
            error: rawApply.error,
            ...(Array.isArray(rawApply.heldRoles)
              ? { heldRoles: heldRolesOf(rawApply.heldRoles) }
              : {}),
          }
        : normaliseApply(rawApply);
    const team = objectOf(body.team);
    if (typeof team.id !== 'number') throw new TeamNotReturnedError();
    return {
      team: team as unknown as Department,
      apply,
      notice: stringOrNull(body.notice),
      warnings: listOf(body.warnings).filter(
        (warning): warning is string => typeof warning === 'string'
      ),
    };
  },

  applyPreset: async (
    teamId: number,
    preset: PresetRef,
    moveRoles?: boolean
  ): Promise<ApplyResult> => {
    try {
      const response = await apiClient.post<unknown>(`/api/departments/${teamId}/apply-preset`, {
        preset,
        ...(moveRoles === undefined ? {} : { moveRoles }),
      });
      return normaliseApply(unwrap(response.data));
    } catch (err) {
      throw rolesHeldOrSame(err);
    }
  },

  applyItems: async (teamId: number, itemIds: number[]): Promise<ApplyResult> => {
    const response = await apiClient.post<unknown>(`/api/departments/${teamId}/apply-items`, {
      itemIds,
    });
    return normaliseApply(unwrap(response.data));
  },

  /** The workspace's email mailboxes, switched-off ones too, and whether the AI chooses teams. */
  listMailboxes: async (): Promise<MailboxList> => {
    const response = await apiClient.get<unknown>('/api/departments/mailboxes');
    const { entries, aiChoice } = readMailboxes(response.data);
    return { mailboxes: entries.map(({ option }) => option), aiChoice };
  },

  /** The same list as one saved team sees it: which mailboxes it is linked to. */
  listTeamMailboxes: async (teamId: number): Promise<TeamMailboxList> => {
    const response = await apiClient.get<unknown>(`/api/departments/${teamId}/mailboxes`);
    const { entries, aiChoice } = readMailboxes(response.data);
    return {
      mailboxes: entries.map(({ option, raw }) => ({
        ...option,
        linked: raw.linked === true,
        autoReplyEnabled: typeof raw.autoReplyEnabled === 'boolean' ? raw.autoReplyEnabled : null,
      })),
      aiChoice,
    };
  },

  /** Set exactly which mailboxes the team takes mail from. */
  setMailboxes: async (teamId: number, messageSourceIds: number[]): Promise<void> => {
    await apiClient.put(`/api/departments/${teamId}/mailboxes`, { messageSourceIds });
  },

  /** Which team would take this email. Saves nothing; may cost one AI call. */
  tryEmail: async (input: TryEmailInput, signal?: AbortSignal): Promise<TryEmailResult> => {
    const response = await apiClient.post<unknown>('/api/departments/try-email', input, { signal });
    return normaliseTry(unwrap(response.data));
  },

  saveAsPreset: async (
    teamId: number,
    input: { name: string; description: string }
  ): Promise<{ preset: PresetView; skipped: SkippedRule[] }> => {
    const response = await apiClient.post<unknown>(
      `/api/departments/${teamId}/save-as-preset`,
      input
    );
    const body = objectOf(unwrap(response.data));
    return {
      preset: normalisePreset(body.preset) ?? emptyPreset(),
      skipped: listOf(body.skipped).flatMap((entry) => {
        const one = objectOf(entry);
        return typeof one.name === 'string'
          ? [{ flow: stringOf(one.flow), name: one.name, reason: stringOf(one.reason) }]
          : [];
      }),
    };
  },

  archivePreset: async (id: number): Promise<void> => {
    await apiClient.delete(`/api/departments/presets/workspace/${id}`);
  },

  setRole: async (teamId: number, role: TeamRole, on: boolean): Promise<void> => {
    await apiClient.patch(`/api/departments/${teamId}/roles`, { role, on });
  },

  listLibrary: async (params: {
    flow?: string;
    q?: string;
    page?: number;
    pageSize?: number;
  }): Promise<{
    items: WorkspaceLibraryItem[];
    total: number;
    page: number;
    pageSize: number;
    countsByFlow: Record<string, number>;
  }> => {
    const response = await apiClient.get<unknown>('/api/departments/library', {
      params: paramsOf(params),
    });
    const body = objectOf(unwrap(response.data));
    return {
      items: listOf(body.items).map(normaliseLibraryItem).filter(notNull),
      total: numberOf(body.total),
      page: numberOf(body.page) || 1,
      pageSize: numberOf(body.pageSize),
      countsByFlow: numbersOf(body.countsByFlow),
    };
  },

  ruleSummary: async (teamId: number): Promise<TeamRuleSummary[]> => {
    const response = await apiClient.get<unknown>(`/api/departments/${teamId}/rules/summary`);
    return listOf(unwrap(response.data)).flatMap((entry) => {
      const one = objectOf(entry);
      return typeof one.flow === 'string'
        ? [
            {
              flow: one.flow,
              total: numberOf(one.total),
              active: numberOrNull(one.active),
              neverFired: numberOrNull(one.neverFired),
            },
          ]
        : [];
    });
  },

  teamRules: async (
    teamId: number,
    params: { flow: string; neverFired?: boolean; page?: number; pageSize?: number }
  ): Promise<{ items: TeamRuleRow[]; total: number; page: number; pageSize: number }> => {
    const { neverFired, ...rest } = params;
    const response = await apiClient.get<unknown>(`/api/departments/${teamId}/rules`, {
      params: paramsOf({ ...rest, neverFired: neverFired ? 'true' : undefined }),
    });
    const body = objectOf(unwrap(response.data));
    return {
      items: listOf(body.items).map(normaliseRuleRow).filter(notNull),
      total: numberOf(body.total),
      page: numberOf(body.page) || 1,
      pageSize: numberOf(body.pageSize),
    };
  },
};
