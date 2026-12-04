import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useHipaaModeStore } from '@/stores/hipaaModeStore';
import { renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useAuthStore } from '@/stores/authStore';

const get = vi.hoisted(() => vi.fn((..._args: unknown[]) => new Promise<unknown>(() => {})));
vi.mock('@/lib/api-client', () => ({ apiClient: { get } }));
beforeEach(() => {
  get.mockClear();
});
const { useCustomApiLookupAvailabilityState, useCustomApiLookupOptions } = await import(
  '../useCustomApiLookup'
);

afterEach(() => {
  useHipaaModeStore.setState({ hipaaMode: false, settled: false });
  vi.restoreAllMocks();
});
describe.each([true, false])('HIPAA mode %s', (on) => {
  beforeEach(() => useHipaaModeStore.setState({ hipaaMode: on, settled: true }));
  it('custom API lookups', () => {
    useAuthStore.setState({ selectedOrganizationId: 1 });
    const { result } = renderHook(
      () => [useCustomApiLookupAvailabilityState('thread'), useCustomApiLookupOptions('thread')],
      {
        wrapper: ({ children }) => (
          <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
        ),
      }
    );
    expect(result.current[0]).toBe(on ? 'none' : 'loading');
    expect(get.mock.calls.length > 0).toBe(!on);
  });
});
