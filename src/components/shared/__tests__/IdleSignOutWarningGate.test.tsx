import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { IdleSignOutWarningGate } from '@/components/shared/IdleSignOutWarningGate';
import { setIdleSignOutMinutes, startIdleSignOut, stopIdleSignOut } from '@/lib/idleSignOut';
import { startUserIdleWatch, stopUserIdleWatch } from '@/lib/userIdle';
import { useAuthStore } from '@/stores/authStore';

const loads = vi.hoisted(() => ({ count: 0 }));
vi.mock('@/components/shared/IdleSignOutWarning', () => {
  loads.count += 1;
  return { IdleSignOutWarning: () => <p>warning ready</p> };
});

beforeEach(() => {
  useAuthStore.setState({ user: { id: 1 } as never, isAuthenticated: true });
  startUserIdleWatch();
  startIdleSignOut();
});
afterEach(() => {
  setIdleSignOutMinutes(null);
  stopIdleSignOut();
  stopUserIdleWatch();
  useAuthStore.setState({ user: null, isAuthenticated: false });
});

it('downloads the warning only once a server says it has a limit', async () => {
  render(<IdleSignOutWarningGate />);
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(loads.count).toBe(0);
  act(() => setIdleSignOutMinutes(15));
  expect(await screen.findByText('warning ready')).toBeInTheDocument();
  expect(loads.count).toBe(1);
  act(() => setIdleSignOutMinutes(null));
  expect(screen.queryByText('warning ready')).toBeNull();
});
