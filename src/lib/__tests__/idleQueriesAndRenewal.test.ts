/** react-query polls and the early session renewal, in an idle tab. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryObserver } from '@tanstack/react-query';

const ensureFreshSession = vi.fn<() => Promise<void>>();
vi.mock('@/lib/api-client', () => ({ ensureFreshSession: () => ensureFreshSession() }));

import { pauseQueriesWhileIdle } from '@/lib/queryClient';
import { clearSessionClock, noteSessionIssued, noteSessionRenewed } from '@/lib/sessionClock';
import { nextRenewalAt, startSessionRenewal, stopSessionRenewal } from '@/lib/sessionRenewal';
import { startUserIdleWatch, stopUserIdleWatch } from '@/lib/userIdle';
import { useAuthStore } from '@/stores/authStore';

const MINUTE = 60_000;
const touch = () => window.dispatchEvent(new Event('keydown'));

beforeEach(() => {
  vi.useFakeTimers();
  ensureFreshSession.mockReset().mockImplementation(() => {
    noteSessionRenewed('15m');
    return Promise.resolve();
  });
  startUserIdleWatch();
});
afterEach(() => {
  stopSessionRenewal();
  stopUserIdleWatch();
  clearSessionClock();
  useAuthStore.setState({ isAuthenticated: false });
  vi.useRealTimers();
});

describe('react-query', () => {
  it('a polled query stops when idle and is read once on return; an unpolled one is not', async () => {
    const client = new QueryClient();
    client.mount();
    const stop = pauseQueriesWhileIdle(client);
    const polled = vi.fn(() => Promise.resolve(1));
    const plain = vi.fn(() => Promise.resolve(1));
    const ends = [
      new QueryObserver(client, { queryKey: ['a'], queryFn: polled, refetchInterval: MINUTE }),
      new QueryObserver(client, { queryKey: ['b'], queryFn: plain, refetchOnWindowFocus: false }),
    ].map((observer) => observer.subscribe(() => undefined));
    await vi.advanceTimersByTimeAsync(5 * MINUTE);
    expect(polled.mock.calls.length).toBeGreaterThanOrEqual(5);
    await vi.advanceTimersByTimeAsync(6 * MINUTE);
    polled.mockClear();
    plain.mockClear();
    await vi.advanceTimersByTimeAsync(60 * MINUTE);
    expect(polled).not.toHaveBeenCalled();
    touch();
    await vi.advanceTimersByTimeAsync(100);
    expect(polled).toHaveBeenCalledTimes(1);
    expect(plain).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(polled).toHaveBeenCalledTimes(2);
    ends.forEach((end) => end());
    stop();
    client.unmount();
  });
});

describe('early session renewal', () => {
  const signIn = () => {
    useAuthStore.setState({ isAuthenticated: true });
    startSessionRenewal();
    noteSessionIssued('15m');
  };

  it('used: renewed before the end. Idle: never, then once at the first input', async () => {
    signIn();
    for (let minute = 0; minute < 15; minute++) {
      touch();
      await vi.advanceTimersByTimeAsync(MINUTE);
    }
    expect(ensureFreshSession).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(11 * MINUTE);
    ensureFreshSession.mockClear();
    await vi.advanceTimersByTimeAsync(120 * MINUTE);
    expect(ensureFreshSession).not.toHaveBeenCalled();
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
    touch();
    await vi.advanceTimersByTimeAsync(0);
    expect(ensureFreshSession).toHaveBeenCalledTimes(1);
    touch();
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(ensureFreshSession).toHaveBeenCalledTimes(1);
  });

  it('back with a token another tab renewed: nothing to renew', async () => {
    signIn();
    await vi.advanceTimersByTimeAsync(60 * MINUTE);
    localStorage.setItem('session.accessIssuedAt', String(Date.now()));
    touch();
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(ensureFreshSession).not.toHaveBeenCalled();
    expect((nextRenewalAt() ?? 0) - Date.now()).toBeGreaterThan(11 * MINUTE);
  });

  it('another tab renews while this one is used: this one’s renewal moves', async () => {
    signIn();
    await vi.advanceTimersByTimeAsync(9 * MINUTE);
    const before = nextRenewalAt() ?? 0;
    const value = String(Date.now());
    localStorage.setItem('session.accessIssuedAt', value);
    window.dispatchEvent(
      new StorageEvent('storage', { key: 'session.accessIssuedAt', newValue: value })
    );
    expect((nextRenewalAt() ?? 0) - before).toBeGreaterThan(8 * MINUTE);
  });
});
