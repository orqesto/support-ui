/**
 * The teams panel on a channel card says why something did not go through. It used to write a
 * refused save only to the log: the admin pressed Save, nothing changed, and nothing said why
 * (for example a team with no routing rule and no description, which the server refuses to link).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

vi.mock('@/features/settings/hooks/useAiDraftsOff', () => ({
  useAiDraftsOff: () => ({ off: false, resolved: true, available: true }),
  useRefreshAiDrafts: () => () => undefined,
}));
const svc = vi.hoisted(() => ({
  getAll: vi.fn(),
  getSourceDepartments: vi.fn(),
  setSourceDepartments: vi.fn(),
  updateSourceDepartmentLink: vi.fn(),
}));
vi.mock('@/services/department.service', () => ({
  departmentService: { getAll: svc.getAll },
}));
vi.mock('@/services/integrations.service', () => ({
  integrationsService: {
    getSourceDepartments: svc.getSourceDepartments,
    setSourceDepartments: svc.setSourceDepartments,
    updateSourceDepartmentLink: svc.updateSourceDepartmentLink,
  },
}));
vi.mock('@/components/shared/DepartmentMultiPicker', () => ({ DepartmentMultiPicker: () => null }));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), info: vi.fn() } }));

import { SourceDepartmentEditor } from '../SourceDepartmentEditor';

const refusal = (message: string) =>
  Object.assign(new Error('Request failed'), {
    response: { status: 400, data: { success: false, error: message } },
  });
const onSaved = vi.fn();
const renderEditor = () =>
  render(<SourceDepartmentEditor sourceId={1} onClose={() => {}} onSaved={onSaved} />);
const save = () => screen.findByRole('button', { name: 'Save' });

beforeEach(() => {
  vi.clearAllMocks();
  svc.getAll.mockImplementation((_inactive: boolean, onTeamsMode?: (value: boolean) => void) => {
    onTeamsMode?.(true);
    return Promise.resolve([
      { id: 4, name: 'Support', active: true },
      { id: 5, name: 'Returns', active: true },
    ]);
  });
  svc.getSourceDepartments.mockResolvedValue({
    success: true,
    data: [{ id: 9, departmentId: 4, name: 'Support', isDefault: true, autoReplyEnabled: true }],
  });
  svc.setSourceDepartments.mockResolvedValue({ success: true });
  svc.updateSourceDepartmentLink.mockResolvedValue({ success: true });
});

describe('SourceDepartmentEditor: failures are shown', () => {
  it("a refused save shows the server's reason and keeps the panel open", async () => {
    const reason = 'Returns: Describe what this team handles or give it a routing rule.';
    svc.setSourceDepartments.mockRejectedValue(refusal(reason));
    renderEditor();
    fireEvent.click(await save());
    expect(await screen.findByText(reason)).toBeInTheDocument();
    expect(onSaved).not.toHaveBeenCalled();
    // The next save clears the message and goes through.
    svc.setSourceDepartments.mockResolvedValue({ success: true });
    fireEvent.click(await save());
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(reason)).not.toBeInTheDocument();
  });

  it('a save that fails without a reason says the teams could not be saved', async () => {
    svc.setSourceDepartments.mockRejectedValue(new Error('Network Error'));
    renderEditor();
    fireEvent.click(await save());
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('a refused automatic-replies switch says so', async () => {
    svc.updateSourceDepartmentLink.mockRejectedValue(new Error('Network Error'));
    renderEditor();
    fireEvent.click(await screen.findByText('Automatic replies on'));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('a failed load says so and offers no Save (it would overwrite the stored teams)', async () => {
    svc.getSourceDepartments.mockRejectedValue(new Error('Network Error'));
    renderEditor();
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
    expect(svc.setSourceDepartments).not.toHaveBeenCalled();
  });

  it('CONTROL: a save that goes through shows no message', async () => {
    renderEditor();
    fireEvent.click(await save());
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
