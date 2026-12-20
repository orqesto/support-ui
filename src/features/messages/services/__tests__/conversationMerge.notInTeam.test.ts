import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Merge picker option (a): the backend leaves people outside the survivor's team out of the
 * choice and names them in `notInTeamIds`, on the assignee 409 and on a settled merge. An older
 * backend sends no such field: no names, no crash. Invented data.
 */
const post = vi.fn();
vi.mock('@/lib/api-client', () => ({
  apiClient: { post: (...args: unknown[]): unknown => post(...args), get: vi.fn() },
}));

const { conversationMergeService, MergeAssigneeConflictError } = await import(
  '@/features/messages/services/conversationMerge.service'
);

const httpError = (status: number, data: unknown) =>
  Object.assign(new Error('http'), { status, data });

beforeEach(() => {
  post.mockReset();
});

describe('conversationMergeService notInTeamIds', () => {
  it('carries notInTeamIds on the assignee 409', async () => {
    post.mockRejectedValue(
      httpError(409, {
        error: 'assignee_conflict',
        data: { assigneeIds: [7, 9], notInTeamIds: [11] },
      })
    );
    const err = await conversationMergeService.merge(12, [34]).catch((caught: unknown) => caught);
    expect(err).toBeInstanceOf(MergeAssigneeConflictError);
    expect((err as InstanceType<typeof MergeAssigneeConflictError>).assigneeIds).toEqual([7, 9]);
    expect((err as InstanceType<typeof MergeAssigneeConflictError>).notInTeamIds).toEqual([11]);
  });

  it('returns notInTeamIds from a settled merge', async () => {
    post.mockResolvedValue({ data: { success: true, data: { notInTeamIds: [11, 'x', 13] } } });
    await expect(conversationMergeService.merge(12, [34])).resolves.toEqual({
      notInTeamIds: [11, 13],
    });
  });

  it('an older backend (no notInTeamIds) gives empty lists, not a crash', async () => {
    post.mockResolvedValueOnce({ data: { success: true } });
    await expect(conversationMergeService.merge(12, [34])).resolves.toEqual({ notInTeamIds: [] });
    post.mockResolvedValueOnce(undefined);
    await expect(conversationMergeService.merge(12, [34])).resolves.toEqual({ notInTeamIds: [] });
    post.mockRejectedValueOnce(
      httpError(409, { error: 'assignee_conflict', data: { assigneeIds: [7, 9] } })
    );
    const err = await conversationMergeService.merge(12, [34]).catch((caught: unknown) => caught);
    expect((err as InstanceType<typeof MergeAssigneeConflictError>).notInTeamIds).toEqual([]);
  });
});
