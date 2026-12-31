/**
 * The thread's side panel (its tabs: AI, notes, the customer…) sits above the thread on a narrow
 * window and beside it from 1024px. It is ONE element that moves between the two places
 * (useMovablePanel): drawn at each place, the switch built it again, and a half-written note or
 * contact field was gone after turning a tablet (found 2026-12-29).
 */
import { it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Message } from '@/types';

// Any service method: a mock resolving to an empty list unless a test overrides it.
const { serviceMock, svc } = vi.hoisted(() => {
  const serviceMock = () => {
    const fns: Record<string, ReturnType<typeof vi.fn>> = {};
    return new Proxy(fns, {
      get: (target, key: string) => {
        if (!(key in target)) target[key] = vi.fn().mockResolvedValue([]);
        return target[key];
      },
    });
  };
  return {
    serviceMock,
    svc: { message: null as unknown as Record<string, ReturnType<typeof vi.fn>> },
  };
});

vi.mock('@/services/message.service', () => {
  svc.message = serviceMock();
  return { messageService: svc.message };
});
vi.mock('@/services/organization.service', () => ({ organizationService: serviceMock() }));
vi.mock('@/features/tickets/services/category.service', () => ({ categoryService: serviceMock() }));
vi.mock('@/services/settings.service', () => ({ labelService: serviceMock() }));
vi.mock('@/services/assignment.service', () => ({ assignmentService: serviceMock() }));
vi.mock('@/lib/api-client', () => ({ apiClient: serviceMock() }));
vi.mock('@/lib/socketManager', () => ({
  getSocket: vi.fn(() => null),
  releaseSocket: vi.fn(),
  subscribeToEvent: vi.fn(),
  unsubscribeFromEvent: vi.fn(),
}));
vi.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({ hasPermission: () => true, isGlobalAdmin: false }),
}));
vi.mock('@/hooks/useDepartments', () => ({
  useDepartments: () => ({ departments: [] }),
  useDepartmentById: () => null,
}));
vi.mock('@/hooks/useAiConfigured', () => ({ useAiConfigured: () => ({ configured: true }) }));
const aiDrafts = vi.hoisted(() => ({ off: false, resolved: true }));
vi.mock('@/features/settings/hooks/useAiDraftsOff', () => ({
  useAiDraftsOff: () => ({ off: aiDrafts.off, resolved: aiDrafts.resolved }),
  useRefreshAiDrafts: () => () => undefined,
}));
const media = vi.hoisted(() => ({ wide: false }));
vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => media.wide }));
vi.mock('@/hooks/useCurrentOrgCode', () => ({ useCurrentOrgCode: () => 'acme' }));
vi.mock('@/stores/authStore', () => ({
  useAuthStore: (select: (store: unknown) => unknown) => select({ user: { id: 7 } }),
}));

vi.mock('../MessageComposer', () => ({
  MessageComposer: ({
    shortcutHint,
    decisions,
    setComposer,
    onSend,
  }: {
    shortcutHint?: string;
    decisions?: React.ReactNode;
    setComposer: (value: string) => void;
    onSend: () => void;
  }) => (
    <div data-testid="composer">
      {shortcutHint}
      <button type="button" onClick={() => setComposer('<p>Label is on its way</p>')}>
        type draft
      </button>
      <button type="button" onClick={onSend}>
        send draft
      </button>
      {decisions}
    </div>
  ),
}));
vi.mock('@/contexts/ThemeContext', () => ({
  useTheme: () => ({ theme: 'light', resolvedTheme: 'light', setTheme: vi.fn() }),
}));
vi.mock('../MessagePanelTabs', () => ({
  MessagePanelTabs: ({ variant }: { variant?: string }) => (
    <div data-testid="panel-tabs" data-variant={variant ?? 'rail'}>
      {/* Uncontrolled: its text lives in the element, so a rebuilt panel shows it empty. */}
      <input aria-label="Panel note" />
    </div>
  ),
}));
vi.mock('../ThreadMessageItem', () => ({ ThreadMessageItem: () => null }));
vi.mock('../MessageGhostBubble', () => ({
  MessageGhostBubble: ({ ghostOption }: { ghostOption: { answer?: string } | null }) => (
    <div data-testid="ghost">{ghostOption?.answer ?? ''}</div>
  ),
}));
vi.mock('@/features/contacts/components/ContactProfilePanel', () => ({
  ContactProfilePanel: () => null,
}));
vi.mock('@/features/messages/components/SimilarMessagesDialog', () => ({
  SimilarMessagesDialog: () => null,
}));
vi.mock('../PromoteToKbDialog', () => ({ PromoteToKbDialog: () => null }));

import { MessageDetail } from '../MessageDetail';

const message = {
  id: 202,
  subject: 'Refund?',
  content: 'Hello',
  fromEmail: 'cust@example.com',
  fromName: 'Cust',
  sender: 'Cust <cust@example.com>',
  status: 'in_progress',
  lastReplyFromClient: null,
  assigneeId: null,
  metadata: {},
  createdAt: '2026-09-24T10:00:00Z',
} as unknown as Message;

afterEach(() => {
  media.wide = false;
  cleanup();
  vi.clearAllMocks();
});

it('what is typed in the panel survives the switch to two columns, and back', () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const tree = () => (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <MessageDetail message={message} onClose={vi.fn()} isSideOver />
      </MemoryRouter>
    </QueryClientProvider>
  );
  const view = render(tree());
  const note = screen.getByLabelText('Panel note');
  fireEvent.change(note, { target: { value: 'half a note' } });
  expect(screen.queryByTestId('detail-sidebar')).toBeNull();

  media.wide = true;
  view.rerender(tree());
  expect(within(screen.getByTestId('detail-sidebar')).getByLabelText('Panel note')).toBe(note);
  expect(note).toHaveValue('half a note');
  expect(screen.getAllByTestId('panel-tabs')).toHaveLength(1);

  media.wide = false;
  view.rerender(tree());
  expect(screen.queryByTestId('detail-sidebar')).toBeNull();
  expect(screen.getByLabelText('Panel note')).toBe(note);
  expect(note).toHaveValue('half a note');
});
