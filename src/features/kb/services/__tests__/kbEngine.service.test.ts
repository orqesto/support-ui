import { describe, it, expect, vi, beforeEach } from 'vitest';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn() }));
vi.mock('@/lib/api-client', () => ({ apiClient: api }));

import {
  answerKbQuestion,
  getEngineSummary,
  getKbQuestions,
  listEntryVersions,
  restoreEntryVersion,
  undoKbQuestion,
  rollbackEngineWindow,
  searchKbCases,
} from '../kbEngine.service';
import { kbAutoActionsService } from '../kbAutoActions.service';
import { normaliseAutoChange, KB_FINDINGS } from '../kb.service';
import { KB_FINDING_TEXT } from '@/features/kb/lib/kbFinding';

const ok = (data: unknown) => ({ data: { success: true, data } });

beforeEach(() => vi.resetAllMocks());

describe('kbEngine service URLs and bodies', () => {
  it('questions: sends only the filters given and returns the page', async () => {
    const page = { items: [], total: 0, nextCursor: null, olderThan7d: 0 };
    api.get.mockResolvedValue(ok(page));
    expect(await getKbQuestions({ departmentId: 3, search: ' refund ', cursor: '40' })).toBe(page);
    expect(api.get).toHaveBeenCalledWith('/api/knowledge-base/questions', {
      params: { departmentId: 3, search: 'refund', cursor: '40' },
    });
    await getKbQuestions();
    expect(api.get).toHaveBeenLastCalledWith('/api/knowledge-base/questions', { params: {} });
  });

  it('answer: posts the choice, and text only when given', async () => {
    api.post.mockResolvedValue(
      ok({ suggestionId: 9, kind: 'merge', choice: 'accept', result: {} })
    );
    await answerKbQuestion(9, 'accept');
    expect(api.post).toHaveBeenLastCalledWith('/api/knowledge-base/questions/9/answer', {
      choice: 'accept',
    });
    await answerKbQuestion(9, 'both_wrong', 'Neither');
    expect(api.post).toHaveBeenLastCalledWith('/api/knowledge-base/questions/9/answer', {
      choice: 'both_wrong',
      text: 'Neither',
    });
  });

  it('summary: the team goes in the query only when given; null findings stay null', async () => {
    const summary = { findings: null, findingsComputedAt: null };
    api.get.mockResolvedValue(ok(summary));
    expect(await getEngineSummary()).toBe(summary);
    expect(api.get).toHaveBeenLastCalledWith('/api/knowledge-base/engine/summary', {
      params: undefined,
    });
    await getEngineSummary(4);
    expect(api.get).toHaveBeenLastCalledWith('/api/knowledge-base/engine/summary', {
      params: { departmentId: 4 },
    });
  });

  it('case search: passes search, team, scope and limit', async () => {
    api.get.mockResolvedValue(ok([]));
    await searchKbCases({ search: 'refund', departmentId: 2, scopeKey: 's:5', limit: 10 });
    expect(api.get).toHaveBeenCalledWith('/api/knowledge-base/cases/search', {
      params: { search: 'refund', departmentId: 2, scopeKey: 's:5', limit: 10 },
    });
  });

  it('versions: lists oldest first from data.versions', async () => {
    api.get.mockResolvedValue(ok({ versions: [{ version: 1 }, { version: 2 }] }));
    expect(await listEntryVersions(7)).toEqual([{ version: 1 }, { version: 2 }]);
    expect(api.get).toHaveBeenCalledWith('/api/knowledge-base/entries/7/versions');
  });

  it('restore: posts to the version route; includeLater only when asked', async () => {
    api.post.mockResolvedValue(ok({ restoredTo: 2, newVersion: 5 }));
    expect(await restoreEntryVersion(7, 2)).toEqual({ restoredTo: 2, newVersion: 5 });
    expect(api.post).toHaveBeenLastCalledWith(
      '/api/knowledge-base/entries/7/versions/2/restore',
      {}
    );
    await restoreEntryVersion(7, 2, true);
    expect(api.post).toHaveBeenLastCalledWith('/api/knowledge-base/entries/7/versions/2/restore', {
      includeLater: true,
    });
  });

  it('rollback: posts the body as given and returns the widened result', async () => {
    const result = { dryRun: true, matched: 3, skipped: [{ entryId: 1, reason: 'changed_after' }] };
    api.post.mockResolvedValue(ok(result));
    const body = { from: '2026-10-01T00:00:00Z', to: '2026-10-02T00:00:00Z', dryRun: true };
    expect(await rollbackEngineWindow(body)).toBe(result);
    expect(api.post).toHaveBeenCalledWith('/api/knowledge-base/engine/rollback', body);
  });

  it('mined-approval undo posts to the unapprove route', async () => {
    api.post.mockResolvedValue({});
    await kbAutoActionsService.unapproveMined(62);
    expect(api.post).toHaveBeenCalledWith(
      '/api/knowledge-base/auto-actions/approved-mined/62/unapprove',
      {}
    );
  });
});

describe('restore 409 returns refused', () => {
  const refuse = (data: Record<string, unknown>) =>
    api.post.mockRejectedValue(Object.assign(new Error('Conflict'), { status: 409, data }));

  it('later changes carry the later versions', async () => {
    refuse({ code: 'LATER_CHANGES', error: 'Someone changed it', later: [{ version: 4 }] });
    expect(await restoreEntryVersion(7, 2)).toEqual({
      refused: 'later_changes',
      later: [{ version: 4 }],
      message: 'Someone changed it',
    });
  });

  it.each([
    [{ code: 'TEXT_REDACTED' }, { refused: 'text_redacted' }],
    [
      { code: 'MERGED_INTO_CASE', caseId: 12 },
      { refused: 'merged_into_case', caseId: 12 },
    ],
    [
      { code: 'USE_ACTION_UNDO', action: 'auto:hold' },
      { refused: 'use_action_undo', action: 'auto:hold' },
    ],
    [{ error: 'try again' }, { refused: 'changed_meanwhile' }],
  ])('%j resolves to a typed refusal', async (body, expected) => {
    refuse(body);
    expect(await restoreEntryVersion(7, 2)).toMatchObject(expected);
  });

  it('anything else still throws', async () => {
    api.post.mockRejectedValue(Object.assign(new Error('boom'), { status: 500 }));
    await expect(restoreEntryVersion(7, 2)).rejects.toThrow('boom');
    api.post.mockRejectedValue(Object.assign(new Error('nope'), { status: 403 }));
    await expect(restoreEntryVersion(7, 2)).rejects.toThrow('nope');
  });
});

describe('undoKbQuestion', () => {
  const refuse = (data: Record<string, unknown>) =>
    api.post.mockRejectedValue(Object.assign(new Error('conflict'), { status: 409, data }));

  it('a 200 with no restored entries (or no reopened flag) is still a reopen', async () => {
    api.post.mockResolvedValue({ data: { data: { restored: [] } } });
    expect(await undoKbQuestion(9)).toEqual({ reopened: true, restored: [] });
  });

  it('posts to the question and returns the restored entries', async () => {
    api.post.mockResolvedValue({
      data: { data: { reopened: true, restored: [{ entryId: 5, publicId: 'KB-5' }] } },
    });
    expect(await undoKbQuestion(9)).toEqual({
      reopened: true,
      restored: [{ entryId: 5, publicId: 'KB-5' }],
    });
    expect(api.post).toHaveBeenCalledWith('/api/knowledge-base/questions/9/undo', {});
  });

  it('409 refusals are values: blocked entries, already undone, and an unknown code', async () => {
    refuse({
      error: 'x',
      code: 'UNDO_BLOCKED',
      blocked: [{ entryId: 5, publicId: 'KB-5', reason: 'changed_after' }],
    });
    expect(await undoKbQuestion(9)).toMatchObject({
      refused: 'blocked',
      blocked: [{ entryId: 5, reason: 'changed_after' }],
    });
    // Round 24: a personal-data block keeps its fields and the server's words…
    refuse({
      error:
        'Nothing was undone: the text it would put back could not be checked for personal data.',
      code: 'UNDO_BLOCKED',
      blocked: [
        {
          entryId: 7,
          publicId: 'KB-7',
          reason: 'personal_data',
          unreadable: true,
          notChecked: 'unreadable',
        },
      ],
    });
    expect(await undoKbQuestion(9)).toEqual({
      refused: 'blocked',
      message:
        'Nothing was undone: the text it would put back could not be checked for personal data.',
      blocked: [
        {
          entryId: 7,
          publicId: 'KB-7',
          reason: 'personal_data',
          unreadable: true,
          notChecked: 'unreadable',
        },
      ],
    });
    // …and none sent is '' (the screen words it), never a generic line shown as the reason.
    refuse({ code: 'UNDO_BLOCKED', blocked: [] });
    expect(await undoKbQuestion(9)).toEqual({ refused: 'blocked', blocked: [], message: '' });
    refuse({ code: 'QUESTION_ALREADY_UNDONE' });
    expect(await undoKbQuestion(9)).toEqual({
      refused: 'already_undone',
      message: 'This answer cannot be undone.',
    });
    refuse({ error: 'x', code: 'QUESTION_ALREADY_UNDONE' });
    expect(await undoKbQuestion(9)).toMatchObject({ refused: 'already_undone' });
    refuse({ error: 'x', code: 'SOMETHING_NEW' });
    expect(await undoKbQuestion(9)).toMatchObject({ refused: 'other' });
    // Retired by the backend (undo always reopens): an unknown code, so the server's words show.
    refuse({ error: 'Nothing to undo here.', code: 'QUESTION_NOTHING_TO_UNDO' });
    expect(await undoKbQuestion(9)).toEqual({ refused: 'other', message: 'Nothing to undo here.' });
  });

  it('anything else throws', async () => {
    api.post.mockRejectedValue(Object.assign(new Error('boom'), { status: 500 }));
    await expect(undoKbQuestion(9)).rejects.toThrow('boom');
  });
});

describe('contract details', () => {
  it('every one of the six findings has wording', () => {
    expect(KB_FINDINGS).toHaveLength(6);
    for (const finding of KB_FINDINGS) expect(KB_FINDING_TEXT[finding].title).toBeTruthy();
  });

  it('autoChange keeps undoVersion and undoBlocked; the old "unapprove" undo is gone', () => {
    const base = { action: 'approveMined', undo: 'unapprove_mined', at: null };
    expect(
      normaliseAutoChange({ ...base, undoVersion: 3, undoBlocked: 'changed_after' })
    ).toMatchObject({
      undo: 'unapprove_mined',
      undoVersion: 3,
      undoBlocked: 'changed_after',
    });
    expect(normaliseAutoChange(base)).toMatchObject({ undoVersion: null, undoBlocked: null });
    expect(normaliseAutoChange({ ...base, undo: 'unapprove' })).toBeNull();
  });
});
