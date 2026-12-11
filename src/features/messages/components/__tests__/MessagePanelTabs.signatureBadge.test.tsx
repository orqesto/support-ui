import { describe, expect, it, vi } from 'vitest';
import { createRef, type ReactNode } from 'react';
import { render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { MessagePanelTabs, type MessagePanelTabsProps } from '../MessagePanelTabs';
import type { Message } from '@/types';

vi.mock('../AiTabPanel', () => ({ AiTabPanel: () => null }));
vi.mock('@/features/contacts/hooks/useContactProfile', () => ({
  useContactProfile: () => ({ loading: false, contact: null }),
}));
vi.mock('@/features/custom-api/services/customApiLookup.service', () => ({
  customApiLookupService: {
    run: vi.fn(),
    availability: () => Promise.resolve(false),
    lookupOptions: () => Promise.resolve([]),
  },
}));
vi.mock('@/services/message.service', () => ({
  messageService: { getKBReferences: () => Promise.resolve({ success: true, data: [] }) },
}));

const noop = () => {};
const renderTabs = (attachments: unknown[]) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MemoryRouter>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </MemoryRouter>
  );
  const props = {
    message: {
      id: 5,
      sender: 'a@b.example',
      channel: 'email',
      createdAt: '2026-09-22T10:00:00Z',
      metadata: {},
    } as unknown as Message,
    variant: 'rail',
    tab: 'notes',
    setTab: noop,
    panelOpen: false,
    setPanelOpen: noop,
    notes: [],
    onNoteUpdated: noop,
    onNoteDeleted: noop,
    noteActivityLog: [],
    messageActivity: [],
    sortedThread: [],
    threadRefreshKey: 0,
    currentUserId: 9,
    leadState: null,
    setLeadState: noop,
    leadFieldDefs: [],
    onGhostClick: noop,
    setComposerMode: noop,
    noteEditorRef: createRef(),
    attachments,
  } as unknown as MessagePanelTabsProps;
  return render(<MessagePanelTabs {...props} />, { wrapper });
};
const filesTab = () => screen.getByRole('button', { name: /^Files/ });

describe('MessagePanelTabs — Files badge', () => {
  it('badge ignores signature images', () => {
    renderTabs([
      { id: 1, signature: true },
      { id: 2, signature: true },
      { id: 3, signature: true },
    ]);
    expect(within(filesTab()).queryByText(/\d/)).not.toBeInTheDocument();
  });

  it('CONTROL: a pasted screenshot (signature false or absent) is counted', () => {
    renderTabs([{ id: 1, signature: false }, { id: 2 }, { id: 3, signature: true }]);
    expect(within(filesTab()).getByText('2')).toBeInTheDocument();
  });
});
