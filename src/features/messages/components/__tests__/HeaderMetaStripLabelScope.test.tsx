/**
 * The thread's label picker follows the server's team rule: another team's label is listed but
 * greyed, naming its team — ticking it used to be refused by the server and silently untick
 * itself. A thread still waiting to be routed has no team yet (its stored one is a placeholder),
 * so only workspace-wide labels are tickable there. A chip the thread shows through its contact
 * or linked ticket offers no remove that cannot work here, and says where it comes from.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { fireEvent, render, screen, cleanup } from '@testing-library/react';
import type { Message } from '@/types';
import type { Label } from '@/services/settings.service';

vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));
vi.mock('@/hooks/useDepartments', () => ({
  useDepartmentById: () => null,
  useDepartments: () => ({
    data: [
      { id: 3, name: 'Billing' },
      { id: 4, name: 'Sales' },
    ],
  }),
}));
const perms = { isOrgAdmin: true };
vi.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({ hasPermission: () => true, isOrgAdmin: perms.isOrgAdmin }),
}));
/** The signed-in user: not a global admin; `departmentIds` are the teams they belong to. */
const viewer = { user: { id: 1, role: 'user', departmentIds: [3] as number[] } };
vi.mock('@/stores/authStore', () => ({
  useAuthStore: (select: (state: typeof viewer) => unknown) => select(viewer),
}));
vi.mock('@/services/message.service', () => ({ messageService: {} }));
vi.mock('@/components/admin/AssignmentSelect', () => ({ AssignmentSelect: () => null }));
vi.mock('@/features/messages/components/WhyParked', () => ({ WhyParked: () => null }));

const { HeaderMetaStrip } = await import('../HeaderMetaStrip');

afterEach(() => {
  cleanup();
  perms.isOrgAdmin = true;
  viewer.user.departmentIds = [3];
});

const label = (
  id: number,
  name: string,
  departmentIds: number[],
  source?: Label['source']
): Label => ({
  id,
  name,
  color: '#2563eb',
  departmentIds,
  source,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
});
const VIP = label(1, 'VIP', []);
const REFUND = label(2, 'Refund', [3]);
const LEAD = label(3, 'Lead', [4]);
const ESCALATED = label(4, 'Escalated', [3, 4]);

const thread = (over: Partial<Message> = {}): Message =>
  ({
    id: 10,
    channel: 'email',
    sender: 'customer@example.com',
    subject: 'Test',
    status: 'open',
    departmentId: 3,
    needsHumanReview: false,
    createdAt: '2026-01-01T10:00:00Z',
    metadata: {},
    ...over,
  }) as Message;

const renderStrip = (message: Message, messageLabels: Label[] = [], onToggleLabel = vi.fn()) => {
  render(
    <HeaderMetaStrip
      message={message}
      categories={[]}
      messageLabels={messageLabels}
      allLabels={[VIP, REFUND, LEAD, ESCALATED]}
      hasManageLabels
      showLabelPicker
      labelsStatus="ready"
      updatingCategory={false}
      onSetCategory={vi.fn()}
      onToggleLabel={onToggleLabel}
      onToggleLabelPicker={vi.fn()}
      onCloseLabelPicker={vi.fn()}
      onCreateLabel={vi.fn()}
    />
  );
  return onToggleLabel;
};

const row = (name: RegExp) => screen.getByRole('option', { name });

describe('thread label picker — team scope', () => {
  it("greys another team's label with its team named; org-wide and own-team labels stay tickable", () => {
    renderStrip(thread({ departmentId: 3 }));
    expect(row(/^Lead/).getAttribute('aria-disabled')).toBe('true');
    expect(row(/^Lead/).textContent).toContain('Only for Sales');
    for (const name of [/^VIP/, /^Refund/, /^Escalated/]) {
      expect(row(name).getAttribute('aria-disabled')).toBe('false');
    }
  });

  it("clicking another team's label does nothing (no assign is attempted)", () => {
    const onToggleLabel = renderStrip(thread({ departmentId: 3 }));
    fireEvent.click(row(/^Lead/));
    expect(onToggleLabel).not.toHaveBeenCalled();
    // CONTROL: a tickable row does reach the toggle.
    fireEvent.click(row(/^Refund/));
    expect(onToggleLabel).toHaveBeenCalledWith(REFUND);
  });

  it('a thread waiting to be routed treats its placeholder team as no team: only org-wide labels', () => {
    renderStrip(thread({ status: 'needs_routing', departmentId: 3 }));
    expect(row(/^VIP/).getAttribute('aria-disabled')).toBe('false');
    expect(row(/^Refund/).getAttribute('aria-disabled')).toBe('true');
    expect(row(/^Refund/).textContent).toContain('Only for Billing');
    expect(row(/^Escalated/).textContent).toContain('Only for Billing, Sales');
  });
});

describe('thread label chips from the contact or the linked ticket', () => {
  it("offer no remove and say where they come from; the thread's own label keeps its ×", () => {
    renderStrip(thread(), [
      { ...VIP, source: 'contact' },
      { ...ESCALATED, source: 'ticket' },
      { ...REFUND, source: 'conversation' },
    ]);
    expect(screen.queryByLabelText('Remove VIP')).toBeNull();
    expect(screen.queryByLabelText('Remove Escalated')).toBeNull();
    expect(screen.getByLabelText('Remove Refund')).toBeTruthy();
    expect(screen.getByText('(from the contact)', { exact: false })).toBeTruthy();
    expect(screen.getByText('(from the linked ticket)', { exact: false })).toBeTruthy();
    // …and the picker does not offer to untick them either.
    expect(row(/^VIP/).getAttribute('aria-disabled')).toBe('true');
    expect(row(/^VIP/).textContent).toContain('Set on the contact');
  });
});

describe('thread label picker — the greyed row', () => {
  it('dims its dot and name but not its note (dimmed, the note was too faint to read)', () => {
    renderStrip(thread({ departmentId: 3 }));
    const lead = row(/^Lead/);
    expect(lead.className).not.toContain('opacity-50');
    expect(screen.getAllByText('Lead')[0].className).toContain('opacity-50');
    expect(screen.getAllByText('Only for Sales')[0].className).not.toContain('opacity-50');
  });
});

describe('thread label picker — "Create …" only where it can succeed', () => {
  const typeName = () =>
    fireEvent.change(screen.getByRole('combobox', { name: 'Labels' }), {
      target: { value: 'Brand new' },
    });

  it('a thread waiting for a team: offered to an admin (its label is workspace-wide)…', () => {
    renderStrip(thread({ status: 'needs_routing' }));
    typeName();
    expect(screen.getByText('Create "Brand new"')).toBeTruthy();
  });

  it('…but not to anyone else (the server refuses them a workspace-wide label)', () => {
    perms.isOrgAdmin = false;
    renderStrip(thread({ status: 'needs_routing' }));
    typeName();
    expect(screen.queryByText('Create "Brand new"')).toBeNull();
  });

  it("CONTROL: a routed thread offers it to a non-admin of its team (the label is the team's)", () => {
    perms.isOrgAdmin = false;
    renderStrip(thread({ status: 'open', departmentId: 3 }));
    typeName();
    expect(screen.getByText('Create "Brand new"')).toBeTruthy();
  });

  it("not to a non-admin outside the thread's team (the server: only teams you belong to)", () => {
    perms.isOrgAdmin = false;
    viewer.user.departmentIds = [4];
    renderStrip(thread({ status: 'open', departmentId: 3 }));
    typeName();
    expect(screen.queryByText('Create "Brand new"')).toBeNull();
  });

  it('CONTROL: an admin outside the team may still create it', () => {
    viewer.user.departmentIds = [4];
    renderStrip(thread({ status: 'open', departmentId: 3 }));
    typeName();
    expect(screen.getByText('Create "Brand new"')).toBeTruthy();
  });
});
