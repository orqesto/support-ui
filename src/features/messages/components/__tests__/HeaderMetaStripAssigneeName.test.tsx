/**
 * The thread header hands the assignee's NAME to the Assigned picker, so an assignee the pickable
 * list leaves out (a platform admin, a deactivated member) is still named there, not shown as
 * "Select assignee".
 */
import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import type { Message } from '@/types';

const seen = vi.hoisted(() => ({ props: null as null | Record<string, unknown> }));
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));
vi.mock('@/hooks/useDepartments', () => ({
  useDepartmentById: () => null,
  useDepartments: () => ({ data: [] }),
}));
vi.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({ hasPermission: () => true, isOrgAdmin: true }),
}));
vi.mock('@/stores/authStore', () => ({ useAuthStore: () => ({ id: 1, role: 'admin' }) }));
vi.mock('@/services/message.service', () => ({ messageService: {} }));
vi.mock('@/components/admin/AssignmentSelect', () => ({
  AssignmentSelect: (props: Record<string, unknown>) => {
    seen.props = props;
    return null;
  },
}));

const { HeaderMetaStrip } = await import('../HeaderMetaStrip');

describe('HeaderMetaStrip — Assigned', () => {
  it('passes the assignee id AND name to the picker', () => {
    const message = {
      id: 1,
      channel: 'email',
      sender: 'customer@example.com',
      subject: 'Test',
      status: 'open',
      needsHumanReview: false,
      createdAt: '2026-01-01T10:00:00Z',
      metadata: {},
      assigneeId: 1,
      assigneeName: 'Pat Admin',
    } as Message;
    render(
      <HeaderMetaStrip
        message={message}
        categories={[]}
        messageLabels={[]}
        allLabels={[]}
        hasManageLabels
        showLabelPicker={false}
        updatingCategory={false}
        onSetCategory={vi.fn()}
        onToggleLabel={vi.fn()}
        onToggleLabelPicker={vi.fn()}
        onCloseLabelPicker={vi.fn()}
        onCreateLabel={vi.fn()}
      />
    );
    expect(seen.props).toMatchObject({ currentAssigneeId: 1, currentAssigneeName: 'Pat Admin' });
  });
});
