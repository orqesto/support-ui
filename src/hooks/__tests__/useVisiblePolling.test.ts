import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useVisiblePolling, type PollingOptions } from '@/hooks/useVisiblePolling';
import { startUserIdleWatch, stopUserIdleWatch } from '@/lib/userIdle';

const MINUTE = 60_000;
const touch = () => {
  act(() => void window.dispatchEvent(new Event('keydown')));
};
const advance = (ms: number) => {
  act(() => void vi.advanceTimersByTime(ms));
};
const setVisibility = (state: 'visible' | 'hidden') =>
  act(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
    document.dispatchEvent(new Event('visibilitychange'));
  });
const poll = (options?: PollingOptions) => {
  const tick = vi.fn();
  renderHook(() => useVisiblePolling(tick, true, MINUTE, options));
  return tick;
};

beforeEach(() => {
  vi.useFakeTimers();
  startUserIdleWatch();
});
afterEach(() => {
  stopUserIdleWatch();
  Reflect.deleteProperty(document, 'visibilityState');
  vi.useRealTimers();
});

describe('useVisiblePolling', () => {
  it('stops when idle, and reads once on return', () => {
    const tick = poll();
    advance(5 * MINUTE);
    expect(tick).toHaveBeenCalledTimes(6);
    advance(6 * MINUTE);
    tick.mockClear();
    advance(60 * MINUTE);
    expect(tick).not.toHaveBeenCalled();
    touch();
    expect(tick).toHaveBeenCalledTimes(1);
    advance(MINUTE);
    expect(tick).toHaveBeenCalledTimes(2);
  });

  it('an idle hidden tab that is shown reads once, not twice', () => {
    const tick = poll();
    setVisibility('hidden');
    advance(20 * MINUTE);
    tick.mockClear();
    setVisibility('visible');
    expect(tick).toHaveBeenCalledTimes(1);
  });

  it('after a sleep the overdue beat does not ask', () => {
    const tick = poll();
    tick.mockClear();
    vi.setSystemTime(Date.now() + 8 * 60 * MINUTE);
    advance(5 * MINUTE);
    expect(tick).not.toHaveBeenCalled();
  });

  it('immediate: false — nothing at the start, still once on return', () => {
    const tick = poll({ immediate: false });
    expect(tick).not.toHaveBeenCalled();
    advance(20 * MINUTE);
    tick.mockClear();
    touch();
    expect(tick).toHaveBeenCalledTimes(1);
  });

  it('hidden: paused; with whenHidden it goes on, until idle', () => {
    const plain = poll();
    const hiddenToo = poll({ whenHidden: true });
    setVisibility('hidden');
    plain.mockClear();
    hiddenToo.mockClear();
    advance(5 * MINUTE);
    expect(plain).not.toHaveBeenCalled();
    expect(hiddenToo).toHaveBeenCalledTimes(5);
    advance(6 * MINUTE);
    hiddenToo.mockClear();
    advance(60 * MINUTE);
    expect(hiddenToo).not.toHaveBeenCalled();
  });

  it('work: followed for an hour of idle, then stopped, then again on return', () => {
    const tick = poll({ work: true, whenHidden: true });
    advance(60 * MINUTE);
    expect(tick.mock.calls.length).toBeGreaterThan(55);
    advance(15 * MINUTE);
    tick.mockClear();
    advance(60 * MINUTE);
    expect(tick).not.toHaveBeenCalled();
    touch();
    expect(tick).toHaveBeenCalledTimes(1);
  });
});
