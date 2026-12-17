/**
 * "Website chat" in the Source filter (owner 2026-12-16): one choice that lists every website-chat
 * thread. The backend offers it as a Source row `{ id: 'chat', type: 'widget' }` only in a workspace
 * with a chat widget, and reads `messageSourceId=chat` as "chat threads only". The app sends the
 * value as it is, so these pin each step on the way: the option and its heading, the value every
 * list request carries, a saved link, and the chip's text.
 */
import { render, renderHook, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const getMessageSourceOptions = vi.fn(() =>
  Promise.resolve([
    { id: 3, name: 'Support', type: 'email', active: true, emailProvider: null },
    { id: 'chat', name: 'Website chat', type: 'widget', active: true, emailProvider: null },
  ])
);

vi.mock('@/hooks/usePermissions', () => ({ usePermissions: () => ({ hasPermission: () => true }) }));
vi.mock('@/hooks/useDepartments', () => ({ useDepartments: () => ({ data: [] }) }));
vi.mock('@/hooks/useDepartmentContextKey', () => ({ useDepartmentContextKey: () => 'all' }));
vi.mock('@/hooks/useCurrentOrgCode', () => ({ useCurrentOrgCode: () => 'ADM' }));
vi.mock('@/services/assignment.service', () => ({
  assignmentService: { getAssignableUsers: () => Promise.resolve([]) },
}));
vi.mock('@/features/messages/services/messageSourceOptions.service', () => ({
  getMessageSourceOptions: () => getMessageSourceOptions(),
}));
vi.mock('@/services/settings.service', () => ({ labelService: { getLabels: () => Promise.resolve([]) } }));
vi.mock('@/services/message.service', () => ({
  messageService: {
    getReceivedAtOptions: () => Promise.resolve([]),
    getFilterSignals: () => Promise.resolve(null),
    getById: vi.fn(),
  },
}));
vi.mock('@/lib/logger', () => ({ logger: { error: () => {}, info: () => {}, debug: () => {} } }));

const { useFilterOptions } = await import('../useFilterOptions');
const { buildFilterDefs, EMPTY_DYNAMIC_OPTIONS } = await import('../filterSchema');
const { tokensOf } = await import('../filterTokens');
const { threadApiFilters } = await import('@/features/messages/hooks/threadApiFilters');
const { buildSharedFilters } = await import('../../kanbanSharedFilters');
const { buildContactsApiFilters } = await import('../../contactsApiFilters');
const { useMessagesUrlSync } = await import('@/features/messages/hooks/useMessagesUrlSync');
const { defaultFilters, useMessagesStore } = await import('@/features/messages/stores/messagesStore');

const WEBSITE_CHAT_OPTION = { value: 'chat', label: 'Website chat', section: 'Widget' };

describe('Source "Website chat"', () => {
  beforeEach(() => {
    useMessagesStore.getState().setFilters({ ...defaultFilters });
  });

  it('is offered under the Widget heading, after the mailboxes', async () => {
    const { result } = renderHook(() => useFilterOptions());
    await waitFor(() => expect(result.current.sources).toHaveLength(2));
    expect(result.current.sources[0]).toMatchObject({ value: '3', label: 'Support', section: 'Email' });
    expect(result.current.sources[1]).toMatchObject(WEBSITE_CHAT_OPTION);
  });

  it('the list, the board and the contacts view all send messageSourceId=chat', () => {
    const filters = { ...defaultFilters, messageSourceId: 'chat' };
    expect(threadApiFilters(filters, false).messageSourceId).toBe('chat');
    expect(threadApiFilters(filters, true).messageSourceId).toBe('chat');
    expect(buildSharedFilters(filters).messageSourceId).toBe('chat');
    expect(buildContactsApiFilters(filters).messageSourceId).toBe('chat');
  });

  it('a saved link ?source=chat restores the choice', async () => {
    const Probe = () => {
      useMessagesUrlSync({
        urlSyncedRef: { current: false },
        fetchedMessageIdRef: { current: null },
        fetchMessages: () => Promise.resolve(),
        selectedMessage: null,
        setSelectedMessage: () => undefined,
      });
      return null;
    };
    render(
      <MemoryRouter initialEntries={['/threads?source=chat']}>
        <Probe />
      </MemoryRouter>
    );
    await waitFor(() => expect(useMessagesStore.getState().filters.messageSourceId).toBe('chat'));
  });

  it('its chip reads "Website chat", not the raw value', () => {
    const defs = buildFilterDefs({ ...EMPTY_DYNAMIC_OPTIONS, sources: [WEBSITE_CHAT_OPTION] });
    const tokens = tokensOf(defs, { ...defaultFilters, messageSourceId: 'chat' }, false);
    const source = tokens.find((token) => token.def.key === 'messageSourceId');
    expect(source?.text).toBe('Website chat');
  });
});
