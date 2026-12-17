/** The single Reanalyse reads `data.reroute` from the API envelope and toasts it. */
import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { QueryClient } from '@tanstack/react-query';

const reanalyze = vi.fn();
const toastSuccess = vi.fn();
const toastWarning = vi.fn();
vi.mock('@/services/message.service', () => ({ messageService: { reanalyze } }));
vi.mock('@/lib/toast', () => ({
  toast: { success: toastSuccess, warning: toastWarning, error: vi.fn(), info: vi.fn() },
}));

const { useHeaderActionHandlers } = await import('../useHeaderHandlers');

const run = async (envelope: unknown) => {
  reanalyze.mockResolvedValue(envelope);
  const onRefresh = vi.fn();
  const { result } = renderHook(() =>
    useHeaderActionHandlers({
      message: { id: 5 } as never,
      orgCode: undefined,
      onRefresh,
      refusalText: () => null,
      queryClient: {} as QueryClient,
      setLinkCopied: vi.fn(),
      linkCopiedTimer: { current: null },
      setCheckingContradiction: vi.fn(),
      setRoutingTo: vi.fn(),
      setReanalyzing: vi.fn(),
    })
  );
  await act(async () => {
    await result.current.handleReanalyze();
  });
  return onRefresh;
};

describe('handleReanalyze toast', () => {
  beforeEach(() => vi.clearAllMocks());

  it('success toast for a moved thread, then refreshes', async () => {
    const onRefresh = await run({
      success: true,
      data: { reroute: { outcome: 'moved', from: null, to: null, method: 'ai' } },
    });
    expect(toastSuccess).toHaveBeenCalledWith(
      'Reanalysed. Team and category re-decided by AI: moved to another team.'
    );
    expect(onRefresh).toHaveBeenCalled();
  });

  it('warning toast for a refused re-decision', async () => {
    await run({
      success: true,
      data: { reroute: { outcome: 'not_permitted', from: null, to: null, method: null } },
    });
    expect(toastWarning).toHaveBeenCalledTimes(1);
    expect(toastSuccess).not.toHaveBeenCalled();
  });

  it('no toast from an older backend', async () => {
    const onRefresh = await run({ success: true, data: { analysis: {} } });
    expect(toastSuccess).not.toHaveBeenCalled();
    expect(toastWarning).not.toHaveBeenCalled();
    expect(onRefresh).toHaveBeenCalled();
  });
});
