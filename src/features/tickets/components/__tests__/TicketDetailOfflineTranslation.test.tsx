/** A ticket description the AI declined: the backup translation as plain text, with its warning. */
import { vi, describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { OfflineMark } from '@/lib/offlineTranslation';
import type { Ticket } from '@/types';

vi.mock('@/hooks/useTeamsEnabled', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  // These tests are about the team row itself: the workspace uses teams.
  useTeamsEnabled: () => true,
  deriveTeamsEnabled: () => true,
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
vi.mock('@/services/message.service', () => ({
  messageService: { getAll: () => Promise.resolve({ data: [] }) },
}));
vi.mock('@/features/tickets/services/ticket.service', () => ({
  ticketService: { update: () => Promise.resolve() },
}));
const perms = { all: true, denied: new Set<string>() };
vi.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({
    hasPermission: (permission: string) => perms.all && !perms.denied.has(permission),
    // The ticket here has no team: creating a label from it is workspace-wide, an admin's.
    isOrgAdmin: true,
  }),
}));
// The sidebar names the ticket's department from the cached list; no query client here.
vi.mock('@/hooks/useDepartments', () => ({
  useDepartmentById: () => undefined,
  useDepartments: () => ({ data: [] }),
}));
vi.mock('@/lib/logger', () => ({ logger: { error: () => {}, info: () => {} } }));
vi.mock('@/components/admin/AssignmentSelect', () => ({ AssignmentSelect: () => null }));
vi.mock('@/components/shared/RichTextEditor', () => ({ default: () => null }));
type Taken = (text: string, title?: string, language?: string, mark?: OfflineMark) => void;
vi.mock('@/components/shared/TranslateButton', () => ({
  TranslateButton: (props: { onTranslated: Taken; onCleared: () => void; readOnly?: boolean }) => (
    <>
      <button
        onClick={() =>
          props.onTranslated('a <5 mg\n<b@x.example> b', 'T', 'en', { factsKept: true })
        }
      >
        backup {String(props.readOnly)}
      </button>
      <button onClick={() => props.onTranslated('<p>by <b>AI</b></p>', 'T', 'en')}>ai</button>
      <button onClick={props.onCleared}>clear</button>
    </>
  ),
}));
vi.mock('../MoveDepartmentDialog', () => ({ MoveDepartmentDialog: () => null }));
vi.mock('../TicketPanelTabs', () => ({ TicketPanelTabs: () => null }));

import { TicketDetail } from '../TicketDetail';

const ticket: Ticket = {
  id: 42,
  title: 'Parcel stuck',
  description: '<p>Hola <b>5</b></p>',
  sender: 'a@example.com',
  status: 'open',
  priority: 'medium',
  categoryId: null,
  assigneeId: null,
  externalId: null,
  externalUrl: null,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

const renderDetail = (shown: Ticket = ticket) =>
  render(
    <MemoryRouter>
      <TicketDetail ticket={shown} showFullPageButton={false} />
    </MemoryRouter>
  );

describe('TicketDetail — a backup translation of the description', () => {
  it('shows all of its text with the warning; the original comes back clean', async () => {
    renderDetail();
    fireEvent.click(await screen.findByText('backup true'));
    expect(screen.getByRole('note').textContent).toContain('the AI declined this text');
    expect(screen.getByText(/a <5 mg/).textContent).toBe('a <5 mg\n<b@x.example> b');

    fireEvent.click(screen.getByText('clear'));
    expect(screen.queryByRole('note')).toBeNull();
    expect(screen.getByText('Hola').tagName).toBe('P');
  });

  it('an AI translation after it takes the warning away and keeps its formatting', async () => {
    renderDetail();
    fireEvent.click(await screen.findByText('backup true'));
    fireEvent.click(screen.getByText('ai'));
    expect(screen.queryByRole('note')).toBeNull();
    expect(screen.getByText('AI').tagName).toBe('B');
  });
});
