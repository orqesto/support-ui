/**
 * The history's "Team/category re-decided" names are read only for a thread that has such an entry
 * (release audit 2026-12-21, LOW-5): the teams list with inactive teams was read on every thread
 * panel. Invented data.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const getAll = vi.fn(() => Promise.resolve([{ id: 3, name: 'Billing' }]));
vi.mock('@/services/department.service', () => ({ departmentService: { getAll } }));
vi.mock('@/lib/api-client', () => ({
  apiClient: { get: vi.fn(() => Promise.resolve({ data: { success: true, data: [] } })) },
}));
const { useRerouteNames } = await import('../useRerouteNames');

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

afterEach(() => {
  cleanup();
  getAll.mockClear();
});

describe('useRerouteNames', () => {
  it('reads no teams for a thread without a re-decided entry', async () => {
    renderHook(() => useRerouteNames(false), { wrapper });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(getAll).not.toHaveBeenCalled();
  });

  it('CONTROL: a thread with one reads the teams and names them', async () => {
    const { result } = renderHook(() => useRerouteNames(true), { wrapper });
    await waitFor(() => expect(result.current.team(3)).toBe('Billing'));
    expect(getAll).toHaveBeenCalledTimes(1);
  });
});
