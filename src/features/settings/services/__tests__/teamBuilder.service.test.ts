import { describe, it, expect, vi, beforeEach } from 'vitest';
import { apiError } from '@/test/apiError';

const get = vi.fn<(...args: unknown[]) => Promise<unknown>>();
const post = vi.fn<(...args: unknown[]) => Promise<unknown>>();
const patch = vi.fn<(...args: unknown[]) => Promise<unknown>>();
const put = vi.fn<(...args: unknown[]) => Promise<unknown>>();
const del = vi.fn<(...args: unknown[]) => Promise<unknown>>();
vi.mock('@/lib/api-client', () => ({
  apiClient: {
    get: (...args: unknown[]) => get(...args),
    post: (...args: unknown[]) => post(...args),
    patch: (...args: unknown[]) => patch(...args),
    put: (...args: unknown[]) => put(...args),
    delete: (...args: unknown[]) => del(...args),
  },
}));

const { teamBuilderService, rolesOf, RolesHeldError } = await import('../teamBuilder.service');

const ok = (data: unknown) => ({ data: { success: true, data } });
const REF = { scope: 'platform', id: 3 } as const;
const HELD = [{ role: 'generalRules', teamId: 7, teamName: 'Front desk' }];

beforeEach(() => {
  get.mockReset();
  post.mockReset();
  patch.mockReset();
  put.mockReset();
  del.mockReset();
});

describe('rolesOf', () => {
  it('returns only true flags', () => {
    const team = {
      id: 1,
      name: 'A',
      slug: 'a',
      description: null,
      color: null,
      active: true,
      isDefault: false,
      generalRules: true,
      billingExtraction: false,
      intentRouted: true,
    };
    expect(rolesOf(team)).toEqual(['generalRules', 'intentRouted']);
    expect(rolesOf({ ...team, generalRules: undefined, intentRouted: undefined })).toEqual([]);
  });
});

describe('createFromPreset', () => {
  it('posts the body and passes a 201 apply.error ROLES_HELD through as data', async () => {
    post.mockResolvedValue(
      ok({
        team: { id: 9, name: 'Billing' },
        apply: { error: 'ROLES_HELD', heldRoles: HELD },
        notice: 'rules_only_until_traffic',
      })
    );
    const out = await teamBuilderService.createFromPreset({
      preset: REF,
      name: 'Billing',
      moveRoles: false,
    });
    expect(post).toHaveBeenCalledWith('/api/departments/from-preset', {
      preset: REF,
      name: 'Billing',
      moveRoles: false,
    });
    expect(out.apply).toEqual({ error: 'ROLES_HELD', heldRoles: HELD });
    expect(out.team.id).toBe(9);
    expect(out.warnings).toEqual([]);
    expect(out.notice).toBe('rules_only_until_traffic');
  });

  it('turns a 409 ROLES_HELD (no team created) into RolesHeldError with heldRoles', async () => {
    post.mockRejectedValue(
      await apiError(409, { success: false, error: 'held', code: 'ROLES_HELD', heldRoles: HELD })
    );
    const err = await teamBuilderService
      .createFromPreset({ preset: REF, name: 'X' })
      .catch((caught: unknown) => caught);
    expect(err).toBeInstanceOf(RolesHeldError);
    expect((err as InstanceType<typeof RolesHeldError>).heldRoles).toEqual(HELD);
  });

  it('throws when the response carries no team id', async () => {
    post.mockResolvedValue(ok({ apply: { inserted: 1 } }));
    await expect(teamBuilderService.createFromPreset({ preset: REF, name: 'X' })).rejects.toThrow(
      'The team was not returned'
    );
  });

  it('rethrows a 403 PLAN_TEAM_LIMIT unchanged', async () => {
    const limit = await apiError(403, { success: false, error: 'limit', code: 'PLAN_TEAM_LIMIT' });
    post.mockRejectedValue(limit);
    await expect(teamBuilderService.createFromPreset({ preset: REF, name: 'X' })).rejects.toBe(
      limit
    );
  });

  it('normalises a successful apply and keeps warnings', async () => {
    post.mockResolvedValue(
      ok({
        team: { id: 9 },
        apply: { inserted: 4, failed: [{ name: 'r', flow: 'spam', code: 'MISSING_ITEM' }] },
        warnings: ['NO_ROUTING_RULES'],
      })
    );
    const out = await teamBuilderService.createFromPreset({ preset: REF, name: 'X' });
    expect(out.apply).toEqual({
      inserted: 4,
      alreadyPresent: 0,
      retired: 0,
      failed: [{ name: 'r', flow: 'spam', code: 'MISSING_ITEM' }],
      rolesSet: [],
      previousHolders: [],
    });
    expect(out.warnings).toEqual(['NO_ROUTING_RULES']);
    expect(out.notice).toBeNull();
  });
});

describe('applyPreset', () => {
  it('posts to the team and unwraps; a missing alreadyPresent reads as 0', async () => {
    post.mockResolvedValue(ok({ inserted: 2, rolesSet: ['intentRouted', 'bogus'] }));
    const out = await teamBuilderService.applyPreset(5, REF, true);
    expect(post).toHaveBeenCalledWith('/api/departments/5/apply-preset', {
      preset: REF,
      moveRoles: true,
    });
    expect(out.alreadyPresent).toBe(0);
    expect(out.rolesSet).toEqual(['intentRouted']);
    expect(out.failed).toEqual([]);
  });

  it('turns 409 ROLES_HELD into RolesHeldError with heldRoles', async () => {
    post.mockRejectedValue(
      await apiError(409, { success: false, error: 'held', code: 'ROLES_HELD', heldRoles: HELD })
    );
    const err = await teamBuilderService.applyPreset(5, REF).catch((caught: unknown) => caught);
    expect(err).toBeInstanceOf(RolesHeldError);
    expect((err as InstanceType<typeof RolesHeldError>).heldRoles).toEqual(HELD);
  });

  it('rethrows any other failure unchanged', async () => {
    const boom = await apiError(404, { success: false, error: 'nope', code: 'NOT_FOUND' });
    post.mockRejectedValue(boom);
    await expect(teamBuilderService.applyPreset(5, REF)).rejects.toBe(boom);
  });
});

describe('the other calls', () => {
  it('applyItems posts itemIds', async () => {
    post.mockResolvedValue(ok({ inserted: 1, alreadyPresent: 1 }));
    const out = await teamBuilderService.applyItems(5, [1, 2]);
    expect(post).toHaveBeenCalledWith('/api/departments/5/apply-items', { itemIds: [1, 2] });
    expect(out.alreadyPresent).toBe(1);
  });

  it('listPresets normalises the view', async () => {
    get.mockResolvedValue(
      ok([
        {
          scope: 'workspace',
          id: 2,
          key: 'k',
          name: 'N',
          description: 'D',
          roles: ['generalRules', 'x'],
          source: 'workspace',
          itemCount: 5,
          flowCounts: { spam: 3, routing: 2, bad: 'x' },
        },
        { id: 'oops' },
      ])
    );
    const out = await teamBuilderService.listPresets();
    expect(get).toHaveBeenCalledWith('/api/departments/presets');
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      scope: 'workspace',
      id: 2,
      roles: ['generalRules'],
      itemCount: 5,
      flowCounts: { spam: 3, routing: 2 },
    });
  });

  it('saveAsPreset returns the preset and the skipped list', async () => {
    post.mockResolvedValue(
      ok({
        preset: { scope: 'workspace', id: 8, key: 'k', name: 'N' },
        skipped: [{ flow: 'sla', name: 's', reason: 'UNSUPPORTED_TYPE' }, 'junk'],
      })
    );
    const out = await teamBuilderService.saveAsPreset(5, { name: 'N', description: '' });
    expect(post).toHaveBeenCalledWith('/api/departments/5/save-as-preset', {
      name: 'N',
      description: '',
    });
    expect(out.preset.id).toBe(8);
    expect(out.preset.flowCounts).toEqual({});
    expect(out.skipped).toEqual([{ flow: 'sla', name: 's', reason: 'UNSUPPORTED_TYPE' }]);
  });

  it('archivePreset and setRole use the right paths', async () => {
    del.mockResolvedValue(ok({ id: 4, active: false }));
    patch.mockResolvedValue(ok({ role: 'intentRouted', on: true, previousHolderId: null }));
    await teamBuilderService.archivePreset(4);
    await teamBuilderService.setRole(5, 'intentRouted', true);
    expect(del).toHaveBeenCalledWith('/api/departments/presets/workspace/4');
    expect(patch).toHaveBeenCalledWith('/api/departments/5/roles', {
      role: 'intentRouted',
      on: true,
    });
  });

  it('listLibrary sends only the params given and normalises', async () => {
    get.mockResolvedValue(
      ok({
        items: [
          { id: 1, flow: 'spam', name: 'n', description: 'd', purposeGroup: null, preview: null },
        ],
        total: 291,
        countsByFlow: { spam: 10, x: 'bad' },
      })
    );
    const out = await teamBuilderService.listLibrary({ flow: 'spam', q: 'a b', page: 2 });
    expect(get).toHaveBeenCalledWith('/api/departments/library', {
      params: { flow: 'spam', q: 'a b', page: 2 },
    });
    expect(out).toMatchObject({ total: 291, page: 1, pageSize: 0, countsByFlow: { spam: 10 } });
    expect(out.items[0].name).toBe('n');
  });

  it('ruleSummary keeps null for uncounted fields', async () => {
    get.mockResolvedValue(
      ok([
        { flow: 'spam', total: 4, active: 3, neverFired: 1 },
        { flow: 'categories', total: 2, active: null, neverFired: null },
      ])
    );
    const out = await teamBuilderService.ruleSummary(5);
    expect(get).toHaveBeenCalledWith('/api/departments/5/rules/summary');
    expect(out[1]).toEqual({ flow: 'categories', total: 2, active: null, neverFired: null });
  });

  it('teamRules sends neverFired as a string and normalises rows', async () => {
    get.mockResolvedValue(
      ok({
        items: [{ id: 1, label: 'L', active: null, matchCount: 0, lastMatchedAt: null }],
        total: 1,
        page: 1,
        pageSize: 25,
      })
    );
    const out = await teamBuilderService.teamRules(5, { flow: 'spam', neverFired: true });
    expect(get).toHaveBeenCalledWith('/api/departments/5/rules', {
      params: { flow: 'spam', neverFired: 'true' },
    });
    expect(out.items[0]).toEqual({
      id: 1,
      label: 'L',
      active: null,
      matchCount: 0,
      lastMatchedAt: null,
      createdAt: null,
    });
  });
});

describe('plain-words calls', () => {
  it('listMailboxes reads the mailboxes and the AI switches', async () => {
    const aiTeamChoiceOn = { atSave: false, waitingMail: true, aiAvailable: true };
    get.mockResolvedValue(
      ok({
        mailboxes: [
          {
            id: 1,
            name: 'Sales',
            address: 'sales@shop.example',
            enabled: true,
            otherActiveTeams: 1,
          },
          { id: 2, name: 'Old', address: null, enabled: false, otherActiveTeams: 0 },
          { name: 'no id' },
        ],
        aiTeamChoiceOn,
      })
    );
    expect(await teamBuilderService.listMailboxes()).toEqual({
      mailboxes: [
        { id: 1, label: 'sales@shop.example', enabled: true, activeTeams: 1 },
        { id: 2, label: 'Old', enabled: false, activeTeams: 0 },
      ],
      aiChoice: aiTeamChoiceOn,
    });
    expect(get).toHaveBeenCalledWith('/api/departments/mailboxes');
  });

  it('listTeamMailboxes adds whether the team is linked and its automatic replies', async () => {
    get.mockResolvedValue(
      ok({
        mailboxes: [
          {
            id: 1,
            name: 'A',
            address: 'a@shop.example',
            enabled: false,
            linked: true,
            otherActiveTeams: 1,
            autoReplyEnabled: false,
          },
          {
            id: 2,
            name: 'B',
            address: null,
            enabled: true,
            linked: false,
            otherActiveTeams: 0,
            autoReplyEnabled: null,
          },
          { id: 3, name: 'C', address: null, enabled: true },
        ],
        aiTeamChoiceOn: { atSave: true, waitingMail: true, aiAvailable: true },
      })
    );
    expect((await teamBuilderService.listTeamMailboxes(5)).mailboxes).toEqual([
      {
        id: 1,
        label: 'a@shop.example',
        enabled: false,
        activeTeams: 1,
        linked: true,
        autoReplyEnabled: false,
      },
      { id: 2, label: 'B', enabled: true, activeTeams: 0, linked: false, autoReplyEnabled: null },
      { id: 3, label: 'C', enabled: true, activeTeams: 0, linked: false, autoReplyEnabled: null },
    ]);
    expect(get).toHaveBeenCalledWith('/api/departments/5/mailboxes');
    get.mockResolvedValue(ok({}));
    await expect(teamBuilderService.listTeamMailboxes(5)).rejects.toThrow();
  });

  it('listMailboxes: switches that cannot be read are null, not "off"; no list throws', async () => {
    const full = { atSave: false, waitingMail: true, aiAvailable: true };
    for (const gone of ['atSave', 'waitingMail', 'aiAvailable'] as const) {
      get.mockResolvedValue(ok({ mailboxes: [], aiTeamChoiceOn: { ...full, [gone]: undefined } }));
      expect((await teamBuilderService.listMailboxes()).aiChoice).toBeNull();
    }
    // An answer without the list must not read as "this workspace has no mailbox".
    get.mockResolvedValue(ok({}));
    await expect(teamBuilderService.listMailboxes()).rejects.toThrow();
  });

  it('setMailboxes puts the ids', async () => {
    put.mockResolvedValue(ok({ messageSourceIds: [1, 2] }));
    await teamBuilderService.setMailboxes(7, [1, 2]);
    expect(put).toHaveBeenCalledWith('/api/departments/7/mailboxes', { messageSourceIds: [1, 2] });
  });

  const TRY = { messageSourceId: 1, subject: '', text: 'Hello' };
  const ANSWER = {
    team: { id: null, name: 'Repairs', isDraft: true },
    sure: false,
    decidedBy: 'ai',
    aiState: 'used',
    aiAtSaveOn: false,
    draftOffered: false,
  };

  it('tryEmail posts the body and reads every field of the answer', async () => {
    post.mockResolvedValue(ok({ ...ANSWER, reason: 'model words' }));
    expect(await teamBuilderService.tryEmail(TRY)).toEqual(ANSWER);
    const { signal } = new AbortController();
    await teamBuilderService.tryEmail(TRY, signal);
    expect(post).toHaveBeenLastCalledWith('/api/departments/try-email', TRY, { signal });
  });

  it('tryEmail: a missing new field reads as "nothing to say"; an unreadable answer throws', async () => {
    const { aiAtSaveOn: _on, draftOffered: _offered, ...older } = ANSWER;
    post.mockResolvedValue(ok({ ...older, team: null }));
    expect(await teamBuilderService.tryEmail(TRY)).toMatchObject({
      team: null,
      aiAtSaveOn: null,
      draftOffered: true,
    });
    post.mockResolvedValue(ok({ ...ANSWER, aiState: 'odd' }));
    await expect(teamBuilderService.tryEmail(TRY)).rejects.toThrow();
  });
});
