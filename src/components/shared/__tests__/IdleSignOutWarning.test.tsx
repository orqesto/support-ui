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
  act(() => void vi.advanceTimersByTime(500));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(useAuthStore.getState().isAuthenticated).toBe(true);
});

it('gives the focus back, and stays a moment so that the tap that answers presses nothing below', () => {
  render(
    <>
      <textarea aria-label="Reply" />
      <IdleSignOutWarning />
    </>
  );
  screen.getByLabelText('Reply').focus();
  act(() => void vi.advanceTimersByTime(14 * 60_000));
  expect(screen.getByLabelText('Reply')).not.toHaveFocus();
  act(() => void window.dispatchEvent(new Event('touchstart')));
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  act(() => void vi.advanceTimersByTime(500));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByLabelText('Reply')).toHaveFocus();
});
