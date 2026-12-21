/**
 * The ticket pickers' thread search is not the thread list: it has no "may be incomplete" notice,
 * so it must never get an answer the search time limit cut. The service sends `fullSearch` for
 * every typed search that does not opt in to the limit (only the thread list does).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from '@/lib/api-client';
import { resetThreadsSearchSupport } from '@/services/threadsQuery';
import { searchThreadCandidates } from '../threadCandidates.service';

const ok = { data: { success: true, data: [], pagination: { total: 0 } } };

describe('searchThreadCandidates and the search time limit', () => {
  beforeEach(() => {
    resetThreadsSearchSupport();
    vi.restoreAllMocks();
  });

  it('a typed search asks the whole answer (fullSearch); no search sends no key', async () => {
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue(ok);
    await searchThreadCandidates('pallet');
    await searchThreadCandidates('   ');
    const bodies = post.mock.calls.map((call) => call[1] as Record<string, unknown>);
    expect(bodies[0]).toMatchObject({ search: 'pallet', fullSearch: true });
    // CONTROL: the picker drops a blank term before the request (threadCandidates.service.ts), so
    // the read is a plain list with no search and no key. The service's own blank/whitespace rule
    // (`sendsFullSearch`) is pinned in searchDeadlineLoadAll.test.tsx, not here.
    expect(bodies[1]).not.toHaveProperty('search');
    expect(bodies[1]).not.toHaveProperty('fullSearch');
  });

  it('on the GET fallback of an older backend too (fullSearch=1, which it ignores)', async () => {
    vi.spyOn(apiClient, 'post').mockRejectedValue(
      Object.assign(new Error('Not Found'), { status: 404 })
    );
    const get = vi.spyOn(apiClient, 'get').mockResolvedValue(ok);
    await searchThreadCandidates('pallet');
    expect(String(get.mock.calls[0][0])).toContain('fullSearch=1');
  });
});
