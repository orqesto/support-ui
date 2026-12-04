/** A profile read refused by HIPAA mode keeps the session; any other 403 ends it. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { User } from '@/types';

const getCurrentUser = vi.hoisted(() => vi.fn());
vi.mock('@/services/user.service', () => ({ userService: { getCurrentUser } }));
vi.mock('@/hooks/useRolePermissionMatrix', () => ({ useRolePermissionMatrix: () => {} }));
vi.mock('@/components/layout/Layout', () => ({
  Layout: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
const { default: App } = await import('@/App');
const { useAuthStore } = await import('@/stores/authStore');

afterEach(() => useAuthStore.setState({ isAuthenticated: false, user: null }));

describe('profile restore', () => {
  it.each([
    ['HIPAA_MODE_BLOCKED', true],
    ['FORBIDDEN', false],
  ])('403 %s: still signed in = %s', async (code, kept) => {
    getCurrentUser.mockReset();
    getCurrentUser.mockRejectedValue(
      Object.assign(new Error('no'), { status: 403, data: { code } })
    );
    useAuthStore.setState({
      isAuthenticated: true,
      user: { id: 1, email: 'a@example.com' } as User,
    });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <App />
      </QueryClientProvider>
    );
    await waitFor(() => expect(getCurrentUser).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(useAuthStore.getState().isAuthenticated).toBe(kept);
  });
});
