/**
 * Console → Maintenance → "Split threads where several customers replied to one email": Check must
 * name the threads Apply would split. It showed the lost-attachments wording ("No lost attachments
 * found") whatever the backend answered. Real page and service over a mocked transport.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { chooseOption } from '@/test/chooseOption';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn() }));
vi.mock('@/lib/api-client', () => ({ apiClient: api }));
vi.mock('@/hooks/usePlatformAdmin', () => ({
  usePlatformSyncCheckpoints: () => ({ isLoading: false, data: [] }),
  useClearSyncCheckpoints: () => ({ mutateAsync: vi.fn() }),
  usePlatformWorkspaces: () => ({
    isLoading: false,
    data: { data: [{ id: 12, name: 'Example Workspace' }] },
  }),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { PlatformMaintenance } from '../PlatformMaintenance';

const answer = (over: Record<string, unknown> = {}) => ({
  data: {
    data: {
      applied: false,
      organizationId: 12,
      checked: 40,
      mixed: 0,
      splittable: 0,
      needsPerson: 0,
      recipientsUnknown: 0,
      split: 0,
      unkeyedConversationIds: [],
      failedConversationIds: [],
      createdConversationIds: [],
      threads: [],
      nextAfterEventId: null,
      moreRemaining: false,
      ...over,
    },
  },
});

const FOUND = {
  mixed: 3,
  splittable: 1,
  needsPerson: 2,
  recipientsUnknown: 1,
  threads: [
    { conversationId: 7, publicId: 'EX-7', customers: 3, moving: 2, action: 'would_split' },
    { conversationId: 8, publicId: null, customers: 2, moving: 1, action: 'needs_person' },
  ],
};

const openRow = async () => {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <PlatformMaintenance />
    </QueryClientProvider>
  );
  await screen.findByTestId('repair-split-campaign-threads');
  await chooseOption(
    document.getElementById('maintenance-workspace') as HTMLElement,
    'Example Workspace'
  );
  // Picking a workspace mounts the row again.
  return screen.getByTestId('repair-split-campaign-threads');
};

const check = async (row: HTMLElement) => {
  fireEvent.click(within(row).getByRole('button', { name: /^Check/ }));
  await within(row).findByText('Check (nothing changed)');
};

const apply = async (row: HTMLElement) => {
  const before = screen.getAllByRole('button', { name: 'Apply' }).length;
  fireEvent.click(within(row).getByRole('button', { name: 'Apply' }));
  await waitFor(() =>
    expect(screen.getAllByRole('button', { name: 'Apply' }).length).toBeGreaterThan(before)
  );
  fireEvent.click(screen.getAllByRole('button', { name: 'Apply' }).at(-1) as HTMLElement);
  await within(row).findByText('Applied');
};

describe('split threads repair: what Check and Apply show', () => {
  beforeEach(() => {
    api.get.mockResolvedValue({
      data: { data: { jobs: [], repairs: { allowed: true, source: 'console' } } },
    });
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('Check names each thread, and says which ones Apply leaves alone', async () => {
    api.post.mockResolvedValue(answer(FOUND));
    const row = await openRow();
    await check(row);
    expect(within(row).getByText('Checked 40 threads.')).toBeTruthy();
    expect(
      within(row).getByText('3 threads hold other customers: 1 can be split, 2 need a person.')
    ).toBeTruthy();
    const items = within(within(row).getByTestId('split-threads')).getAllByRole('listitem');
    expect(items.map((item) => item.textContent)).toEqual([
      'EX-7: 2 of 3 customers would get their own thread',
      'Thread 8: needs a person, Apply leaves it as it is',
    ]);
    expect(within(row).getByText('Showing 2 of 3 threads.')).toBeTruthy();
    expect(
      within(row).getByText(
        '1 thread needs a person because the recipients of a message were never stored.'
      )
    ).toBeTruthy();
    expect(within(row).queryByText(/attachment/)).toBeNull();
  });

  it('nothing to split reads as such, with no list', async () => {
    api.post.mockResolvedValue(answer());
    const row = await openRow();
    await check(row);
    expect(within(row).getByText('No thread needs splitting.')).toBeTruthy();
    expect(within(row).queryByTestId('split-threads')).toBeNull();
    expect(within(row).queryByText(/attachment/)).toBeNull();
  });

  it('a cut-off batch says that more remains', async () => {
    api.post.mockResolvedValue(answer({ moreRemaining: true, nextAfterEventId: 90 }));
    const row = await openRow();
    await check(row);
    expect(within(row).getByText('More threads remain: check the next batch.')).toBeTruthy();
    expect(within(row).getByRole('button', { name: 'Check next batch' })).toBeTruthy();
  });

  it('Apply says what was split, what failed, and which customers to look at', async () => {
    api.post.mockResolvedValueOnce(answer(FOUND)).mockResolvedValueOnce(
      answer({
        ...FOUND,
        applied: true,
        split: 1,
        createdConversationIds: [101, 102],
        failedConversationIds: [9],
        unkeyedConversationIds: [102],
        threads: [
          { conversationId: 7, publicId: 'EX-7', customers: 3, moving: 2, action: 'split' },
        ],
      })
    );
    const row = await openRow();
    await check(row);
    await apply(row);
    expect(within(row).getByText('1 thread was split into 2 new threads.')).toBeTruthy();
    expect(within(row).getByText('EX-7: 2 of 3 customers got their own thread')).toBeTruthy();
    expect(within(row).getByText('Could not be split: thread 9.')).toBeTruthy();
    expect(
      within(row).getByText('Look at these: the customer may now have two threads: thread 102.')
    ).toBeTruthy();
    expect(within(row).queryByText(/attachment/)).toBeNull();
  });
});
