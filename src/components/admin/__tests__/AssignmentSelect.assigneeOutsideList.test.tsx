/**
 * The assignee is not in the pickable list (the BE leaves out platform admins and deactivated
 * members): the box must still name them, never read "Select assignee" while someone is assigned.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { listOptions } from '@/test/chooseOption';

const svc = vi.hoisted(() => ({
  users: [] as object[],
  read: null as null | (() => Promise<object[]>),
}));
vi.mock('@/services/assignment.service', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  assignmentService: {
    getAssignableUsers: () => (svc.read ? svc.read() : Promise.resolve(svc.users)),
    assignThread: vi.fn(() => Promise.resolve()),
    assignMessage: vi.fn(),
    assignTicket: vi.fn(),
  },
}));

const { AssignmentSelect } = await import('../AssignmentSelect');

const agent = (id: number, firstName: string) => ({
  id,
  firstName,
  lastName: 'Example',
  email: `${firstName.toLowerCase()}@example.com`,
  role: 'user',
  eligible: true,
  isMentor: false,
});

const renderLoaded = async (props: {
  currentAssigneeId: number | null;
  currentAssigneeName?: string | null;
}) => {
  render(<AssignmentSelect type="thread" itemId="t-1" {...props} />);
  await waitFor(() =>
    expect(screen.getByRole('combobox', { name: 'Assignee' })).not.toBeInactive()
  );
  return screen.getByRole('combobox', { name: 'Assignee' });
};

afterEach(() => {
  svc.read = null;
});

describe('AssignmentSelect — an assignee outside the pickable list', () => {
  it('while the list loads: "Loading...", no off-list entry even for a member', () => {
    svc.read = () => new Promise(() => undefined);
    render(<AssignmentSelect type="thread" itemId="t-1" currentAssigneeId={2} />);
    expect(screen.getByText('Loading...')).toBeInTheDocument();
    expect(screen.queryByText('Someone not in this list')).toBeNull();
  });

  it('the list read failed: the name still shows; with no name, it says the list did not load', async () => {
    svc.read = () => Promise.reject(new Error('offline'));
    const { unmount } = render(
      <AssignmentSelect
        type="thread"
        itemId="t-1"
        currentAssigneeId={2}
        currentAssigneeName="Ada Example"
      />
    );
    expect(await screen.findByText('Ada Example')).toBeInTheDocument();
    unmount();
    render(<AssignmentSelect type="thread" itemId="t-1" currentAssigneeId={2} />);
    expect(await screen.findByText('Assigned (list did not load)')).toBeInTheDocument();
    expect(screen.queryByText('Someone not in this list')).toBeNull();
  });

  it('names the assignee the list does not hold, and does not offer them as a pick', async () => {
    svc.users = [agent(2, 'Ada'), agent(3, 'Ben')];
    const box = await renderLoaded({ currentAssigneeId: 1, currentAssigneeName: 'Pat Admin ' });
    expect(screen.getByText('Pat Admin')).toBeInTheDocument();
    expect(screen.queryByText('Select assignee')).toBeNull();
    expect(await listOptions(box)).toContain('Pat Admin');
    expect(screen.getByRole('option', { name: 'Pat Admin' })).toHaveAttribute(
      'aria-disabled',
      'true'
    );
  });

  it('no name sent: still says someone is assigned, never the empty placeholder', async () => {
    svc.users = [agent(2, 'Ada')];
    await renderLoaded({ currentAssigneeId: 1, currentAssigneeName: null });
    expect(screen.getByText('Someone not in this list')).toBeInTheDocument();
    expect(screen.queryByText('Select assignee')).toBeNull();
  });

  it('control: an assignee in the list shows their own option, with no extra entry', async () => {
    svc.users = [agent(2, 'Ada'), agent(3, 'Ben')];
    const box = await renderLoaded({ currentAssigneeId: 2, currentAssigneeName: 'Ada Example' });
    expect(screen.getByText('Ada Example (user)')).toBeInTheDocument();
    expect(await listOptions(box)).toEqual([
      'Unassigned',
      'Ada Example (user)',
      'Ben Example (user)',
    ]);
  });

  it('control: nobody assigned reads "Unassigned"', async () => {
    svc.users = [agent(2, 'Ada')];
    await renderLoaded({ currentAssigneeId: null });
    expect(screen.getByText('Unassigned')).toBeInTheDocument();
  });
});
