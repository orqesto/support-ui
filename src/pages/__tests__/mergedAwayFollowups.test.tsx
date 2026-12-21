/**
 * After a merge (review of #1117):
 * - A thread marked merged away in this tab is its own again once a read by id answers with it
 *   (an unmerge in another tab or by a colleague): its re-reads run again. A read that answers
 *   with ANOTHER thread (the redirect of a merged-away one) keeps the mark.
 * - Merged away from the thread's own page: the list we go Back to must not show it from its page
 *   cache, as after a delete.
 * The real messageService over a mocked apiClient, as MessageDetailPageDelete.test.tsx does.
 */
import { vi, describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const api = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock('@/hooks/useCurrentOrgCode', () => ({ useCurrentOrgCode: () => 'ACM' }));
vi.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({ hasPermission: () => true }),
}));
vi.mock('@/lib/api-client', () => ({
  apiClient: { get: api.get, delete: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn() },
}));
vi.mock('@/lib/toast', () => ({
  toast: { error: vi.fn(), success: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));
vi.mock('@/lib/logger', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));
vi.mock('@/components/layout/Layout', () => ({
  Layout: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
// Stand-in for MessageDetail: its header's merge-away calls the page's onMergedAway.
vi.mock('@/features/messages/components/MessageDetail', () => ({
  MessageDetail: ({ onMergedAway }: { onMergedAway?: () => void }) => (
    <div>
      <span>detail</span>
      {onMergedAway && (
        <button type="button" onClick={onMergedAway}>
          merged away
        </button>
      )}
    </div>
  ),
}));

import { MessageDetailPage } from '@/pages/MessageDetailPage';
import { useMessagesStore } from '@/features/messages/shell';
import { markMergedAway, markRestored, wasMergedAway } from '@/lib/mergedAwayThreads';

const answerWith = (id: number) =>
  api.get.mockResolvedValue({
    data: { success: true, data: { id, channel: 'email', sender: 'ada@example.com' } },
  });

const renderPage = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={['/threads/42']}>
        <Routes>
          <Route path="/threads/:id" element={<MessageDetailPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  markRestored(42);
});

describe('a read by id and the merged-away mark', () => {
  it('the read answers with the thread itself: the mark goes', async () => {
    markMergedAway([42]);
    answerWith(42);
    renderPage();
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/api/messages/42'));
    await waitFor(() => expect(wasMergedAway(42)).toBe(false));
  });

  it('control: the read answers with the thread it went into: the mark stays', async () => {
    markMergedAway([42]);
    answerWith(7);
    renderPage();
    await screen.findByText('detail');
    expect(wasMergedAway(42)).toBe(true);
    expect(wasMergedAway(7)).toBe(false);
  });
});

describe("merged away from the thread's own page", () => {
  it('the list page cache is cleared', async () => {
    answerWith(42);
    useMessagesStore
      .getState()
      .setMessages(
        [],
        { page: 1, limit: 20, total: 1, totalPages: 1 } as never,
        undefined as never,
        'stale-page'
      );
    renderPage();
    const button = await screen.findByRole('button', { name: 'merged away' });
    expect(useMessagesStore.getState().getCached('stale-page')).toBeTruthy();
    fireEvent.click(button);
    expect(useMessagesStore.getState().getCached('stale-page')).toBeFalsy();
  });
});
