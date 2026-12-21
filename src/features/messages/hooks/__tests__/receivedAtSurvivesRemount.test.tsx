/**
 * "Delivered to" (`receivedAt`) is an address of ours, so it is never written to the URL. When
 * the list mounts again (Back from the thread page, a reload, a phone's open→Back) it comes from
 * the store. `defaultFilters` names every key now, so the mount must carry it over itself.
 */
import { render, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/hooks/useCurrentOrgCode', () => ({ useCurrentOrgCode: () => 'ADM' }));
vi.mock('@/services/message.service', () => ({ messageService: { getById: vi.fn() } }));

import { useMessagesUrlSync } from '@/features/messages/hooks/useMessagesUrlSync';
import { defaultFilters, useMessagesStore } from '@/features/messages/stores/messagesStore';

let search = '';
const Probe = () => {
  useMessagesUrlSync({
    urlSyncedRef: { current: false },
    fetchedMessageIdRef: { current: null },
    fetchMessages: () => Promise.resolve(),
    selectedMessage: null,
    setSelectedMessage: () => undefined,
  });
  search = useLocation().search;
  return null;
};
const mount = (url: string | { pathname: string; search: string; state?: unknown }) =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Probe />
    </MemoryRouter>
  );

beforeEach(() => {
  search = '';
  useMessagesStore.setState({
    filters: { ...defaultFilters, receivedAt: 'help@example.com', showKBOnly: true },
  });
});

describe('the list mounting again keeps the lenses the URL never holds', () => {
  it('🔴 Back from the thread page keeps "Delivered to"', async () => {
    mount({ pathname: '/threads', search: '?lifecycle=all', state: { restoreSearch: true } });
    await waitFor(() => expect(new URLSearchParams(search).get('lifecycle')).toBe('all'));
    expect(useMessagesStore.getState().filters.receivedAt).toBe('help@example.com');
    expect(search).not.toContain('example.com');
  });

  it('a legacy link that names "Delivered to" wins over the stored one', async () => {
    mount('/threads?lifecycle=all&receivedAt=sales%40example.com');
    await waitFor(() =>
      expect(useMessagesStore.getState().filters.receivedAt).toBe('sales@example.com')
    );
  });

  it('[control] a lens the URL does hold (KB only) follows the URL, not the store', async () => {
    mount('/threads?lifecycle=all');
    await waitFor(() => expect(new URLSearchParams(search).get('lifecycle')).toBe('all'));
    expect(useMessagesStore.getState().filters.showKBOnly).toBe(false);
  });
});
