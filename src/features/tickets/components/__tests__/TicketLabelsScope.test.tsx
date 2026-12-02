/**
 * The ticket's label picker follows the server's team rule like the thread's: another team's
 * label is greyed with its team named, a ticket with no team takes only workspace-wide labels,
 * and a write the server refuses is reported instead of silently doing nothing.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Label } from '@/services/settings.service';

const label = (id: number, name: string, departmentIds: number[]): Label => ({
  id,
  name,
  color: '#2563eb',
  departmentIds,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
});
const VIP = label(1, 'VIP', []);
const REFUND = label(2, 'Refund', [3]);
const LEAD = label(3, 'Lead', [4]);

const assignLabelToTicket = vi.fn<(...args: unknown[]) => Promise<unknown>>();
const createLabel = vi.fn<(...args: unknown[]) => Promise<unknown>>();
const perms = { isOrgAdmin: false };
vi.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({ isOrgAdmin: perms.isOrgAdmin }),
}));
const viewer = { user: { departmentIds: [3] as number[] } };
vi.mock('@/stores/authStore', () => ({
  useAuthStore: (select: (state: typeof viewer) => unknown) => select(viewer),
}));
vi.mock('@/services/settings.service', () => ({
  labelService: {
    getTicketLabels: () => Promise.resolve([]),
    getLabels: () => Promise.resolve([VIP, REFUND, LEAD]),
    assignLabelToTicket: (...args: unknown[]) => assignLabelToTicket(...args),
    removeLabelFromTicket: vi.fn(),
    createLabel: (...args: unknown[]) => createLabel(...args),
  },
}));
vi.mock('@/hooks/useDepartments', () => ({
  useDepartments: () => ({
    data: [
      { id: 3, name: 'Billing' },
      { id: 4, name: 'Sales' },
    ],
  }),
}));
const failure = vi.fn<(...args: unknown[]) => void>();
vi.mock('@/lib/toast', () => ({ toast: { failure: (...args: unknown[]) => failure(...args) } }));

const { TicketLabelsField } = await import('../TicketLabelsField');

beforeEach(() => {
  vi.clearAllMocks();
  perms.isOrgAdmin = false;
  viewer.user.departmentIds = [3];
});
afterEach(cleanup);

const open = async (departmentId: number | null, ticketId = 1) => {
  render(<TicketLabelsField ticketId={ticketId} departmentId={departmentId} canManage />);
  fireEvent.click(screen.getByLabelText('Add label'));
  await screen.findByRole('option', { name: /^VIP/ });
};
const row = (name: RegExp) => screen.getByRole('option', { name });

describe('ticket label picker — team scope', () => {
  it("greys another team's label with its team named; ticking it does nothing", async () => {
    await open(3);
    expect(row(/^Lead/).getAttribute('aria-disabled')).toBe('true');
    expect(row(/^Lead/).textContent).toContain('Only for Sales');
    expect(row(/^Refund/).getAttribute('aria-disabled')).toBe('false');
    fireEvent.click(row(/^Lead/));
    expect(assignLabelToTicket).not.toHaveBeenCalled();
  });

  it('a ticket with no team takes only workspace-wide labels', async () => {
    await open(null, 2);
    expect(row(/^VIP/).getAttribute('aria-disabled')).toBe('false');
    expect(row(/^Refund/).getAttribute('aria-disabled')).toBe('true');
  });

  it('a refused assign is reported, not silently dropped', async () => {
    assignLabelToTicket.mockRejectedValueOnce(
      Object.assign(new Error('404'), {
        response: {
          status: 404,
          data: { success: false, error: 'Label not found or team mismatch' },
        },
      })
    );
    await open(3, 3);
    fireEvent.click(row(/^Refund/));
    await waitFor(() => expect(failure).toHaveBeenCalledTimes(1));
    expect(failure.mock.calls[0][0]).toBe('add “Refund”');
  });
});

describe('ticket label picker — "Create …"', () => {
  const typeName = () =>
    fireEvent.change(screen.getByRole('combobox', { name: 'Labels' }), {
      target: { value: 'Brand new' },
    });

  it("a ticket with a team: the new label is that team's (any label manager may create it)", async () => {
    createLabel.mockResolvedValueOnce(label(9, 'Brand new', [3]));
    assignLabelToTicket.mockResolvedValueOnce(undefined);
    await open(3, 4);
    typeName();
    fireEvent.click(screen.getByText('Create "Brand new"'));
    await waitFor(() => expect(createLabel).toHaveBeenCalledTimes(1));
    expect(createLabel.mock.calls[0][0]).toMatchObject({ name: 'Brand new', departmentIds: [3] });
  });

  it('a ticket of a team the viewer is not in: not offered to a non-admin (refused: not their team)', async () => {
    viewer.user.departmentIds = [4];
    await open(3, 8);
    typeName();
    expect(screen.queryByText('Create "Brand new"')).toBeNull();
  });

  it('a ticket with no team: not offered to a non-admin (it would be workspace-wide, refused)', async () => {
    await open(null, 5);
    typeName();
    expect(screen.queryByText('Create "Brand new"')).toBeNull();
  });

  it('CONTROL: a ticket with no team: an admin may create a workspace-wide label', async () => {
    perms.isOrgAdmin = true;
    createLabel.mockResolvedValueOnce(label(9, 'Brand new', []));
    assignLabelToTicket.mockResolvedValueOnce(undefined);
    await open(null, 6);
    typeName();
    fireEvent.click(screen.getByText('Create "Brand new"'));
    await waitFor(() => expect(createLabel).toHaveBeenCalledTimes(1));
    expect(createLabel.mock.calls[0][0]).toMatchObject({ departmentIds: [] });
  });
});
