/**
 * The merged-away mark and a read by id (review of #1117): a read sent before a merge that answers
 * with the thread after the merge marked it proves nothing, so the mark stays. Through the real
 * messageService over a mocked apiClient. Invented data.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('@/lib/api-client', () => ({
  apiClient: { get: api.get, post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

import { messageService } from '@/services/message.service';
import { markMergedAway, markRestored, wasMergedAway } from '../mergedAwayThreads';

const answer = (id: number) => ({ data: { success: true, data: { id, channel: 'email' } } });

afterEach(() => {
  vi.clearAllMocks();
  markRestored(42);
});

describe('a read by id and the merged-away mark', () => {
  it('a read sent before the merge, answering after it: the mark stays', async () => {
    let settle: (value: unknown) => void = () => {};
    api.get.mockReturnValue(new Promise((resolve) => (settle = resolve)));
    const read = messageService.getById(42);
    markMergedAway([42]);
    settle(answer(42));
    await read;
    expect(wasMergedAway(42)).toBe(true);
  });

  it('control: a read sent after the merge, answering with the thread itself: the mark goes', async () => {
    markMergedAway([42]);
    api.get.mockResolvedValue(answer(42));
    await messageService.getById(42);
    expect(wasMergedAway(42)).toBe(false);
  });

  it('control: a read answering with the thread it went into: the mark stays', async () => {
    markMergedAway([42]);
    api.get.mockResolvedValue(answer(7));
    await messageService.getById(42);
    expect(wasMergedAway(42)).toBe(true);
  });
});
