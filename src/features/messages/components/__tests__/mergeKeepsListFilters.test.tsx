/**
 * A merge from the thread's header that takes this thread away opens the thread it went into, and
 * the agent stays where they were. It used to go to a bare `/threads?id=…`: every filter of the
 * list's URL was dropped, and queue and read went back to All (useMessagesUrlSync). The bulk merge
 * keeps them too (bulkMergeMovesOpenPanel.test.tsx).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type * as MergeServiceModule from '@/features/messages/services/conversationMerge.service';
import type { Message } from '@/types';

const mocks = vi.hoisted(() => ({
  getThreads: vi.fn(),
  merge: vi.fn<(survivorId: number, sourceIds: number[]) => Promise<{ notInTeamIds: number[] }>>(),
  where: { pathname: '', search: '' },
}));

vi.mock('@/features/messages/services/conversationMerge.service', async (importOriginal) => {
  const real = await importOriginal<typeof MergeServiceModule>();
  return {
    ...real,
    conversationMergeService: { ...real.conversationMergeService, merge: mocks.merge },
  };
});
vi.mock('@/services/message.service', () => ({
  messageService: { getThreads: mocks.getThreads },
}));
vi.mock('@/hooks/useCurrentOrgCode', () => ({ useCurrentOrgCode: () => 'TES' }));
vi.mock('@/lib/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));
vi.mock('@/lib/logger', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

const { MergePickerDialog } = await import('../MergeThreads');

const CURRENT = {
  id: 100,
  publicId: 'SUP-100',
  subject: 'Order question',
  sender: 'ann@acme.io',
  channel: 'email',
  createdAt: '2026-09-01T00:00:00Z',
} as unknown as Message;

/** Older than CURRENT, so the confirm step keeps it: CURRENT is merged away. */
const OLDER = {
  sender: 'bob@acme.io',
  latestMessage: {
    id: 7,
    publicId: 'SUP-7',
    subject: 'First mail',
    sender: null,
    channel: 'email',
    createdAt: '2026-08-01T00:00:00Z',
  },
};
/** Newer than CURRENT: CURRENT is kept and nothing moves. */
const NEWER = {
  ...OLDER,
  latestMessage: { ...OLDER.latestMessage, createdAt: '2026-10-01T00:00:00Z' },
};

const Where = () => {
  const location = useLocation();
  mocks.where.pathname = location.pathname;
  mocks.where.search = location.search;
  return null;
};

const picker = <MergePickerDialog open onOpenChange={() => {}} message={CURRENT} />;

const mergeFrom = async (start: string, candidate = OLDER) => {
  mocks.getThreads.mockResolvedValue({ data: [candidate] });
  mocks.merge.mockResolvedValue({ notInTeamIds: [] });
  render(
    <MemoryRouter initialEntries={[start]}>
      <Routes>
        <Route path="/threads" element={picker} />
        <Route path="/threads/:id" element={picker} />
      </Routes>
      <Where />
    </MemoryRouter>
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Choose' }));
  fireEvent.click(screen.getByRole('button', { name: 'Merge' }));
  await waitFor(() => expect(mocks.merge).toHaveBeenCalledTimes(1));
  return mocks.merge.mock.calls[0] as [number, number[]];
};

afterEach(() => {
  vi.clearAllMocks();
  mocks.where.pathname = '';
  mocks.where.search = '';
});

const LIST =
  '/threads?lifecycle=all&queue=suspicious&read=unread&aiState=review&mode=board&id=TES-SUP-100';

describe('a merge from the thread header keeps where the agent is', () => {
  it('the list: every filter of the URL stays, only the id names the thread it went into', async () => {
    const [survivorId] = await mergeFrom(LIST);
    expect(survivorId).toBe(7);
    await waitFor(() => expect(mocks.where.search).toContain('SUP-7'));
    expect(mocks.where.pathname).toBe('/threads');
    const params = new URLSearchParams(mocks.where.search);
    expect(params.get('id')).toBe('TES-SUP-7');
    expect(params.get('lifecycle')).toBe('all');
    expect(params.get('queue')).toBe('suspicious');
    expect(params.get('read')).toBe('unread');
    expect(params.get('aiState')).toBe('review');
    expect(params.get('mode')).toBe('board');
    expect([...params.keys()]).toHaveLength(6);
  });

  it('the list with a trailing slash is still the list', async () => {
    await mergeFrom('/threads/?queue=suspicious&id=TES-SUP-100');
    await waitFor(() => expect(mocks.where.search).toContain('SUP-7'));
    expect(new URLSearchParams(mocks.where.search).get('queue')).toBe('suspicious');
  });

  it("the thread's own page: shows the thread it went into on its own page", async () => {
    await mergeFrom('/threads/TES-SUP-100');
    await waitFor(() => expect(mocks.where.pathname).toBe('/threads/TES-SUP-7'));
    expect(mocks.where.search).toBe('');
  });

  it('control: this thread is kept, so the URL does not move', async () => {
    const [survivorId] = await mergeFrom(LIST, NEWER);
    expect(survivorId).toBe(100);
    expect(mocks.where.pathname).toBe('/threads');
    expect(new URLSearchParams(mocks.where.search).get('id')).toBe('TES-SUP-100');
    expect(new URLSearchParams(mocks.where.search).get('queue')).toBe('suspicious');
  });
});
