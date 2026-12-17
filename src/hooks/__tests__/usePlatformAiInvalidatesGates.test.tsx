/**
 * Saving the platform AI model must refresh BOTH model-gate cards: each shows "Platform model:"
 * and enables Run test from it, so a stale card would run a test against the wrong belief.
 */
import { vi, describe, it, expect } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

vi.mock('@/lib/toast', () => ({ toast: { error: vi.fn(), success: vi.fn(), failure: vi.fn() } }));
vi.mock('@/services/platformSettings.service', () => ({
  platformSettingsService: { updateAi: () => Promise.resolve({}) },
}));

const { useUpdatePlatformAi } = await import('../usePlatformSettings');
const { gateKey } = await import('@/services/commentConditionGate');

describe('useUpdatePlatformAi', () => {
  it.each(['comment_condition', 'note_split', 'cc_recheck'] as const)(
    'invalidates the %s gate card after a save',
    async (kind) => {
      const client = new QueryClient();
      const spy = vi.spyOn(client, 'invalidateQueries');
      const wrapper = ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      );
      const { result } = renderHook(() => useUpdatePlatformAi(), { wrapper });
      act(() => result.current.mutate({} as never));
      await waitFor(() =>
        expect(spy).toHaveBeenCalledWith(expect.objectContaining({ queryKey: gateKey(kind) }))
      );
    }
  );
});
