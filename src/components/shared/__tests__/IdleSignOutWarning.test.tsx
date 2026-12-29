import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { IdleSignOutWarning } from '@/components/shared/IdleSignOutWarning';
import { setIdleSignOutMinutes, startIdleSignOut, stopIdleSignOut } from '@/lib/idleSignOut';
import { startUserIdleWatch, stopUserIdleWatch } from '@/lib/userIdle';
import { useAuthStore } from '@/stores/authStore';

beforeEach(() => {
  vi.useFakeTimers();
  useAuthStore.setState({ user: { id: 1 } as never, isAuthenticated: true });
  startUserIdleWatch();
  startIdleSignOut();
  setIdleSignOutMinutes(15);
});
afterEach(() => {
  setIdleSignOutMinutes(null);
  stopIdleSignOut();
  stopUserIdleWatch();
  useAuthStore.setState({ user: null, isAuthenticated: false });
  vi.useRealTimers();
});

it('counts the last minute down and closes on "Stay signed in"', () => {
  render(<IdleSignOutWarning />);
  expect(screen.queryByRole('dialog')).toBeNull();
  act(() => void vi.advanceTimersByTime(14 * 60_000));
  expect(screen.getByRole('dialog')).toHaveTextContent('signed out in 60 seconds');
  act(() => void vi.advanceTimersByTime(20_000));
  expect(screen.getByRole('dialog')).toHaveTextContent('signed out in 40 seconds');
  fireEvent.click(screen.getByRole('button', { name: 'Stay signed in' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(useAuthStore.getState().isAuthenticated).toBe(true);
});
