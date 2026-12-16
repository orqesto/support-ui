/**
 * The ticket's Assignee field hands the assignee's NAME to the picker, so an assignee the pickable
 * list leaves out (a platform admin, a deactivated member) is named there. The list read sends the
 * name; the by-id read does not (the picker then says "Someone not in this list").
 */
import { vi, describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { Ticket } from '@/types';

const seen = vi.hoisted(() => ({ props: null as null | Record<string, unknown> }));

vi.mock('@/features/messages', () => ({
  addNoopenerHook: () => {},
  useIsPhone: () => false,
  VIEWER_ONLY_REPORTER: {},
  usePresenceWatch: () => ({ available: true, capped: false, viewers: [], settings: null }),
  PresenceEye: () => null,
  useWritingGuard: () => ({
    confirmIfWriting: (_label: string, run: () => void) => run(),
    dialog: null,
  }),
}));
vi.mock('@/services/message.service', () => ({
  messageService: { getAll: () => Promise.resolve({ data: [] }) },
}));
vi.mock('@/services/settings.service', () => ({
  labelService: {
    getTicketLabels: () => Promise.resolve([]),
    getLabels: () => Promise.resolve([]),
  },
}));
vi.mock('@/features/tickets/services/category.service', () => ({
  categoryService: { getAll: () => Promise.resolve({ success: true, data: [] }) },
}));
vi.mock('@/features/tickets/services/ticket.service', () => ({
  ticketService: { update: () => Promise.resolve() },
}));
vi.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({ hasPermission: () => true }),
}));
vi.mock('@/hooks/useDepartments', () => ({
  useDepartmentById: () => undefined,
  useDepartments: () => ({ data: [] }),
}));
vi.mock('@/lib/logger', () => ({ logger: { error: () => {}, info: () => {} } }));
vi.mock('@/components/admin/AssignmentSelect', () => ({
  AssignmentSelect: (props: Record<string, unknown>) => {
    seen.props = props;
    return null;
  },
}));
vi.mock('@/components/shared/RichTextEditor', () => ({ default: () => null }));
vi.mock('@/components/shared/TranslateButton', () => ({ TranslateButton: () => null }));
vi.mock('../MoveDepartmentDialog', () => ({ MoveDepartmentDialog: () => null }));
vi.mock('../TicketPanelTabs', () => ({ TicketPanelTabs: () => null }));

import { TicketDetail } from '../TicketDetail';

describe('TicketDetail — Assignee', () => {
  it('passes the assignee id AND name to the picker', async () => {
    const ticket = {
      id: 42,
      title: 'Parcel stuck',
      description: '',
      sender: 'a@example.com',
      status: 'open',
      priority: 'medium',
      categoryId: null,
      assigneeId: 1,
      assigneeName: 'Pat Admin',
      externalId: null,
      externalUrl: null,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    } as Ticket;
    render(
      <MemoryRouter>
        <TicketDetail ticket={ticket} showFullPageButton={false} />
      </MemoryRouter>
    );
    await screen.findByRole('heading', { name: 'Parcel stuck' });
    expect(seen.props).toMatchObject({ currentAssigneeId: 1, currentAssigneeName: 'Pat Admin' });
  });
});
