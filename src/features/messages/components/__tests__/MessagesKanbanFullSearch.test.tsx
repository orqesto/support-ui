/**
 * The search time limit cuts only reads that opt in (`allowDeadline`): the thread list and its
 * "Also found in other views" check, the reads that say a result may be incomplete. The board does not opt
 * in, so every board read that goes through `getThreads` (Load more, a column read on its own,
 * the badge and scope counts of a backend without `/threads/board`) asks the whole answer — read
 * here on the wire, through the real service.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { apiClient } from '@/lib/api-client';
import { defaultFilters } from '@/features/messages/stores/messagesStore';
import type { MessageThread } from '@/services/message.service';
import {
  resetThreadBoardSupport,
  resetThreadsSearchSupport,
  type ThreadBoardRequest,
} from '@/services/threadsQuery';
import { MessagesKanbanView } from '../MessagesKanbanView';

vi.mock('@/hooks/useDepartmentContextKey', () => ({ useDepartmentContextKey: () => 'dept' }));
vi.mock('@/hooks/useNotificationCounts', () => ({
  NOTIFICATION_COUNTS_KEY: ['notification-counts'],
  useNotificationCounts: () => ({ counts: {}, clearKind: vi.fn() }),
}));
vi.mock('@/components/ui/Select', () => ({ Select: () => null }));
vi.mock('../KanbanCard', () => ({
  KanbanCard: ({ thread }: { thread: MessageThread }) => (
    <div data-testid="card">{thread.threadId}</div>
  ),
}));

const SEARCH_PATH = '/api/messages/threads/search';
const BOARD_PATH = '/api/messages/threads/board';

const page = (id: string, pageNo = 1) => ({
  success: true,
  data: [{ threadId: `${id}-${pageNo}`, latestMessage: { id: pageNo } }],
  pagination: { page: pageNo, limit: 20, total: 100, totalPages: 5 },
  search: null,
});

const boardAnswer = (request: ThreadBoardRequest) => ({
  columns: Object.fromEntries(request.columns.map((col) => [col.id, [page(col.id)]])),
  counts: Object.fromEntries(
    request.counts.map((count) => [
      count.id,
      { pagination: { page: 1, limit: 1, total: 2, totalPages: 2 }, scope: null },
    ])
  ),
});

let boardRoute = true;
const post = vi.spyOn(apiClient, 'post');

beforeEach(() => {
  resetThreadsSearchSupport();
  resetThreadBoardSupport();
  boardRoute = true;
  post.mockReset();
  post.mockImplementation((path: string, body: unknown) => {
    if (path === BOARD_PATH) {
      if (!boardRoute)
        return Promise.reject(Object.assign(new Error('Not Found'), { status: 404 }));
      return Promise.resolve({ data: boardAnswer(body as ThreadBoardRequest) });
    }
    const sent = body as { page?: number };
    return Promise.resolve({ data: page('read', sent.page ?? 1) });
  });
});
afterEach(cleanup);

const renderBoard = (search: string) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MessagesKanbanView
        filters={{ ...defaultFilters, search }}
        onOpen={() => {}}
        refreshKey={0}
        onScopeJump={() => {}}
      />
    </QueryClientProvider>
  );

const openColumn = () => document.querySelector('[data-column="open"]') as HTMLElement;
const searchBodies = () =>
  post.mock.calls
    .filter(([path]) => path === SEARCH_PATH)
    .map(([, body]) => body as Record<string, unknown>);

describe('Board reads through getThreads get the whole answer (fullSearch by default)', () => {
  it('"Load more" with a typed search sends fullSearch', async () => {
    renderBoard('invoice');
    await within(openColumn()).findByText('open-1');
    // CONTROL: the board's own read went first; it has no time limit and is unchanged.
    expect(post.mock.calls[0][0]).toBe(BOARD_PATH);
    expect(post.mock.calls[0][1]).not.toHaveProperty('fullSearch');
    fireEvent.click(within(openColumn()).getByRole('button', { name: /load more/i }));
    await waitFor(() => expect(searchBodies()).toHaveLength(1));
    expect(searchBodies()[0]).toMatchObject({
      search: 'invoice',
      lifecycle: 'open',
      page: 2,
      fullSearch: true,
    });
  });

  it('CONTROL: without a typed search, "Load more" is sent as before, without the key', async () => {
    renderBoard('');
    await within(openColumn()).findByText('open-1');
    fireEvent.click(within(openColumn()).getByRole('button', { name: /load more/i }));
    await waitFor(() => expect(searchBodies()).toHaveLength(1));
    expect(searchBodies()[0]).not.toHaveProperty('fullSearch');
  });

  it('without the board route, every column, badge and scope read sends fullSearch', async () => {
    boardRoute = false;
    renderBoard('invoice');
    // Five columns, three unread badge counts, one scope count.
    await waitFor(() => expect(searchBodies().length).toBeGreaterThanOrEqual(9));
    const bodies = searchBodies();
    // CONTROL: all three kinds of read are among them, each with the typed search.
    expect(bodies.some((body) => body.lifecycle === 'open')).toBe(true);
    expect(bodies.some((body) => body.read === 'unread')).toBe(true);
    expect(bodies.some((body) => body.view === 'board' && body.scope === '1')).toBe(true);
    for (const body of bodies) expect(body).toMatchObject({ search: 'invoice', fullSearch: true });
  });
});
