/**
 * The search time limit can leave row details unread (`search.detailsMissing`). Their fields then
 * hold placeholders — null assignee name, no ticket, no labels, no preview — that are UNKNOWN, not
 * facts (owner 2026-12-21: "unknown, not empty"). A row must never turn them into a wrong state:
 * a colleague's thread offering "Claim", a list that does not re-read on a ticket change.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { MessageThread, RowDetail } from '@/services/message.service';

vi.mock('@/features/settings/hooks/useAiDraftsOff', () => ({
  useAiDraftsOff: () => ({ off: false, resolved: true }),
  useRefreshAiDrafts: () => () => undefined,
}));
vi.mock('@/hooks/useDepartments', () => ({ useDepartments: () => ({ data: [] }) }));
vi.mock('@/stores/authStore', () => ({
  useAuthStore: (pick: (state: { user: { id: number } }) => unknown) => pick({ user: { id: 5 } }),
}));
vi.mock('@/hooks/useCurrentOrgCode', () => ({ useCurrentOrgCode: () => 'COR' }));
vi.mock('@/services/message.service', () => ({ messageService: {} }));
vi.mock('../../presence/useWritingGuard', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useListWritingGuard: () => ({
    confirmIfWriting: (_label: string, run: () => void) => run(),
    dialog: null,
  }),
}));
const assignment = vi.hoisted(() => ({
  getAssignableUsers: vi.fn(),
  assignThread: vi.fn(),
  assignMessage: vi.fn(),
  assignTicket: vi.fn(),
}));
vi.mock('@/services/assignment.service', () => ({ assignmentService: assignment }));

import { defaultFilters } from '@/features/messages/stores/messagesStore';
import { MessageListItem } from '../MessageListItem';
import { RowAssignee } from '../RowAssignee';
import { refreshForServerEvent } from '../serverEventRefresh';
import { ticketChip } from '../ticketChip';

const DANA = {
  id: 9,
  firstName: 'Dana',
  lastName: 'Lee',
  email: 'dana@helpdesk.example',
  photoKey: null,
  role: 'agent',
};

beforeEach(() => {
  // The workspace's assignable users (no department): Dana is in it. The picker asks per team.
  assignment.getAssignableUsers.mockImplementation((_skill?: unknown, departmentId?: number) =>
    Promise.resolve(departmentId === undefined ? [DANA] : [])
  );
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

/** A list row as the backend sends it when the time limit cut these details. */
const row = (
  missing: RowDetail[] | undefined,
  latest: Record<string, unknown> = {},
  extra: Partial<MessageThread> = {}
): MessageThread =>
  ({
    threadId: 'conv_7',
    sender: 'anna@shop.example',
    lastMessageAt: new Date().toISOString(),
    messageCount: 1,
    hasTicket: false,
    linkedTicketStatus: null,
    ticketCount: 0,
    latestIncomingMessage: null,
    ...(missing ? { detailsMissing: missing } : {}),
    latestMessage: {
      id: 7,
      conversationId: 7,
      type: 'inbound',
      subject: 'Refund for the parcel',
      content: null,
      channel: 'email',
      status: 'open',
      departmentId: 3,
      createdAt: new Date().toISOString(),
      metadata: {},
      labels: [],
      assigneeId: 9,
      assigneeName: null,
      assigneePhotoKey: null,
      ...latest,
    },
    ...extra,
  }) as unknown as MessageThread;

const renderAssignee = (thread: MessageThread) =>
  render(
    <MemoryRouter>
      <RowAssignee thread={thread} />
    </MemoryRouter>
  );

describe('assignee not read', () => {
  it('names the assignee from the workspace list — never "Claim"', async () => {
    renderAssignee(row(['assignees']));
    await waitFor(() => expect(screen.getByText('DL')).toBeTruthy());
    expect(screen.queryByText('Claim')).toBeNull();
    expect(screen.getByRole('button', { name: 'Re-assign' })).toBeTruthy();
    // The shared lookup the filter bar already made: the unscoped list, no new kind of request.
    expect(assignment.getAssignableUsers).toHaveBeenCalledWith();
  });

  it('picks the assignee by id from a list of several, not the first or last person', async () => {
    const others = [
      { ...DANA, id: 4, firstName: 'Omar', lastName: 'Kent', email: 'omar@helpdesk.example' },
      { ...DANA, id: 12, firstName: 'Rita', lastName: 'Voss', email: 'rita@helpdesk.example' },
    ];
    assignment.getAssignableUsers.mockResolvedValue([others[0], DANA, others[1]]);
    renderAssignee(row(['assignees']));
    await waitFor(() => expect(screen.getByText('DL')).toBeTruthy());
    expect(screen.queryByText('OK')).toBeNull();
    expect(screen.queryByText('RV')).toBeNull();
  });

  it('someone not in that list: a neutral assigned state, never "Claim"', async () => {
    assignment.getAssignableUsers.mockResolvedValue([]);
    const { container } = renderAssignee(row(['assignees']));
    await waitFor(() => expect(assignment.getAssignableUsers).toHaveBeenCalled());
    expect(screen.queryByText('Claim')).toBeNull();
    expect(container.querySelector('[data-assignee-unknown]')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Re-assign' })).toBeTruthy();
  });

  it('while the list is on its way, and when it fails: neutral, never "Claim"', async () => {
    assignment.getAssignableUsers.mockReturnValue(new Promise(() => {}));
    const pending = renderAssignee(row(['assignees']));
    expect(screen.queryByText('Claim')).toBeNull();
    expect(pending.container.querySelector('[data-assignee-unknown]')).toBeTruthy();
    pending.unmount();

    assignment.getAssignableUsers.mockRejectedValue(new Error('down'));
    const failed = renderAssignee(row(['assignees']));
    await waitFor(() => expect(assignment.getAssignableUsers).toHaveBeenCalledTimes(2));
    expect(screen.queryByText('Claim')).toBeNull();
    expect(failed.container.querySelector('[data-assignee-unknown]')).toBeTruthy();
  });

  it('gives the picker the name it found, not the unread null', async () => {
    renderAssignee(row(['assignees']));
    await waitFor(() => expect(screen.getByText('DL')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Re-assign' }));
    // The team's list (departmentId 3) does not hold Dana: the picker names her as the holder
    // outside it, instead of "Someone not in this list".
    expect(await screen.findByText('Dana Lee')).toBeTruthy();
    expect(screen.queryByText('Someone not in this list')).toBeNull();
  });

  it('an unassigned row whose assignees were not read still offers "Claim" (no id: a fact)', () => {
    renderAssignee(row(['assignees'], { assigneeId: null }));
    expect(screen.getByText('Claim')).toBeTruthy();
    expect(assignment.getAssignableUsers).not.toHaveBeenCalled();
  });

  it('CONTROL: a backend without the field — the row as before, no lookup', () => {
    renderAssignee(row(undefined, { assigneeName: 'Dana Lee' }));
    expect(screen.getByText('DL')).toBeTruthy();
    expect(assignment.getAssignableUsers).not.toHaveBeenCalled();
  });
});

describe('tickets, labels and preview not read', () => {
  const renderRow = (thread: MessageThread) =>
    render(
      <MemoryRouter>
        <MessageListItem thread={thread} onOpen={() => {}} />
      </MemoryRouter>
    );

  it('shows no ticket chip (unknown, so no chip at all) — and no label chips', () => {
    const thread = row(['tickets', 'labels'], { assigneeName: 'Dana Lee' });
    expect(ticketChip(thread, null)).toBeNull();
    const { container } = renderRow(thread);
    expect(container.textContent).not.toMatch(/Ticket|tickets/);
    expect(container.textContent).not.toMatch(/No labels|No ticket/i);
    cleanup();
    // Control: the same row read whole shows both, so the checks above can see a chip.
    const whole = renderRow(
      row(
        undefined,
        { assigneeName: 'Dana Lee', labels: [{ id: 1, name: 'VIP', color: '#f00' }] },
        { hasTicket: true, ticketCount: 1, linkedTicketStatus: 'open' }
      )
    );
    expect(whole.container.textContent).toContain('Ticket');
    expect(whole.container.textContent).toContain('VIP');
  });

  it('the preview says nothing — no "no content" or empty-message hint', () => {
    const { container } = renderRow(row(['content'], { assigneeName: 'Dana Lee' }));
    expect(container.textContent).toContain('Refund for the parcel');
    expect(container.textContent).not.toMatch(/no content|empty|no message|no text/i);
  });

  it('a ticket:updated re-reads the list while a row on screen may have a ticket', () => {
    const view = (rows: MessageThread[]) => ({
      displayMode: 'threads' as const,
      page: 1,
      filters: defaultFilters,
      rows,
    });
    expect(refreshForServerEvent('ticket:updated', {}, view([row(['tickets'])]))).toBe('list');
    // Only the tickets detail matters here, and a whole row with no ticket stays counts-only.
    expect(refreshForServerEvent('ticket:updated', {}, view([row(['labels'])]))).toBe('counts');
    expect(refreshForServerEvent('ticket:updated', {}, view([row(undefined)]))).toBe('counts');
  });
});
