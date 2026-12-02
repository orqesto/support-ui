/**
 * A label tick the server refuses (another team's label: "Label not found or team mismatch", a
 * race, a scope changed meanwhile) used to untick itself with nothing said. It is still undone,
 * and now the agent is told why.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { Label } from '@/services/settings.service';
import type { Message } from '@/types';

const assignLabelToMessage = vi.fn<(...args: unknown[]) => Promise<unknown>>();
const removeLabelFromMessage = vi.fn<(...args: unknown[]) => Promise<unknown>>();
const createLabel = vi.fn<(...args: unknown[]) => Promise<unknown>>();
vi.mock('@/services/settings.service', () => ({
  labelService: {
    assignLabelToMessage: (...args: unknown[]) => assignLabelToMessage(...args),
    removeLabelFromMessage: (...args: unknown[]) => removeLabelFromMessage(...args),
    createLabel: (...args: unknown[]) => createLabel(...args),
  },
}));
const failure = vi.fn<(...args: unknown[]) => void>();
vi.mock('@/lib/toast', () => ({ toast: { failure: (...args: unknown[]) => failure(...args) } }));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn() } }));

const { useHeaderLabelHandlers } = await import('../useHeaderLabels');

const LEAD: Label = {
  id: 3,
  name: 'Lead',
  color: '#2563eb',
  departmentIds: [4],
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};
const refused = Object.assign(new Error('Request failed with status code 404'), {
  response: { status: 404, data: { success: false, error: 'Label not found or team mismatch' } },
});

const setup = (message: Partial<Message>, messageLabels: Label[] = []) => {
  const setMessageLabels = vi.fn();
  const setAllLabels = vi.fn();
  const { result } = renderHook(() =>
    useHeaderLabelHandlers({
      message: { id: 10, status: 'open', departmentId: 3, ...message } as Message,
      messageLabels,
      setMessageLabels,
      setAllLabels,
      beginLabelWrite: vi.fn(),
      endLabelWrite: vi.fn(),
      setShowLabelPicker: vi.fn(),
    })
  );
  return { result, setMessageLabels };
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('useHeaderLabelHandlers — a refused label write', () => {
  it('a refused assign is undone AND reported to the user', async () => {
    assignLabelToMessage.mockRejectedValueOnce(refused);
    const { result, setMessageLabels } = setup({});
    await act(() => result.current.handleToggleLabel(LEAD));
    expect(setMessageLabels).toHaveBeenNthCalledWith(1, [LEAD]); // the optimistic tick
    expect(setMessageLabels).toHaveBeenLastCalledWith([]); // undone
    expect(failure).toHaveBeenCalledTimes(1);
    expect(failure.mock.calls[0][0]).toBe('add “Lead”');
    expect(failure.mock.calls[0][1]).toBe(refused);
  });

  it('a refused remove is undone AND reported', async () => {
    removeLabelFromMessage.mockRejectedValueOnce(refused);
    const { result, setMessageLabels } = setup({}, [LEAD]);
    await act(() => result.current.handleToggleLabel(LEAD));
    expect(setMessageLabels).toHaveBeenLastCalledWith([LEAD]);
    expect(failure.mock.calls[0][0]).toBe('remove “Lead”');
  });

  it('CONTROL: an accepted assign says nothing', async () => {
    assignLabelToMessage.mockResolvedValueOnce(undefined);
    const { result } = setup({});
    await act(() => result.current.handleToggleLabel(LEAD));
    expect(failure).not.toHaveBeenCalled();
  });

  it('a label created on a thread waiting to be routed is workspace-wide, not for its placeholder team', async () => {
    createLabel.mockResolvedValue({ ...LEAD, id: 9, name: 'New' });
    assignLabelToMessage.mockResolvedValue(undefined);
    const unrouted = setup({ status: 'needs_routing', departmentId: 3 }).result;
    await act(() => unrouted.current.handleCreateLabel('New'));
    expect(createLabel.mock.calls[0][0]).toMatchObject({ departmentIds: [] });
    // CONTROL: a routed thread's new label is its team's.
    const routed = setup({ status: 'open', departmentId: 3 }).result;
    await act(() => routed.current.handleCreateLabel('New'));
    expect(createLabel.mock.calls[1][0]).toMatchObject({ departmentIds: [3] });
  });

  it('a failed create is reported', async () => {
    createLabel.mockRejectedValueOnce(new Error('Forbidden'));
    const { result } = setup({});
    await act(() => result.current.handleCreateLabel('New'));
    expect(failure).toHaveBeenCalledWith('create “New”', expect.any(Error));
  });
});
