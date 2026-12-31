/** One idle source per tab: 10 minutes without input, by the clock, visible or hidden. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isUserIdle,
  msSinceHandsInput,
  msSinceInput,
  onUserIdleChange,
  onUserInput,
  startUserIdleWatch,
  stopUserIdleWatch,
  USER_IDLE_AFTER_MS,
  userIdleSnapshot,
  whenUserActive,
  WORK_WHILE_IDLE_LIMIT_MS,
  workMayPoll,
} from '@/lib/userIdle';

const fire = (name: string, target: EventTarget = window) => target.dispatchEvent(new Event(name));
const move = (screenX: number) =>
  window.dispatchEvent(new MouseEvent('pointermove', { screenX, screenY: 5 }));
const setVisibility = (state: 'visible' | 'hidden') => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  fire('visibilitychange', document);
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

describe('becoming idle', () => {
  it('a visible tab nobody touches is idle after 10 minutes, not before', () => {
    expect(document.visibilityState).toBe('visible');
    vi.advanceTimersByTime(USER_IDLE_AFTER_MS - 1);
    expect(userIdleSnapshot()).toBe(false);
    vi.advanceTimersByTime(1_001);
    expect(userIdleSnapshot()).toBe(true);
  });

  it.each(['pointerdown', 'mousedown', 'keydown', 'input', 'wheel', 'touchstart', 'touchmove'])(
    '%s counts as input: it starts the 10 minutes again, and ends idle',
    (name) => {
      vi.advanceTimersByTime(9 * 60_000);
      fire(name);
      vi.advanceTimersByTime(9 * 60_000);
      expect(isUserIdle()).toBe(false);
      vi.advanceTimersByTime(60_000);
      expect(isUserIdle()).toBe(true);
      fire(name);
      expect(userIdleSnapshot()).toBe(false);
    }
  );

  it('a page that scrolls by itself, a pointer that stayed put and the app’s own click are not input', () => {
    move(100);
    for (let minute = 0; minute < 10; minute++) {
      fire('scroll');
      move(100);
      const link = document.createElement('a');
      document.body.append(link);
      link.click();
      vi.advanceTimersByTime(60_000);
    }
    expect(isUserIdle()).toBe(true);
    move(101);
    expect(userIdleSnapshot()).toBe(false);
  });

  it('the first pointer move after a load only says where the pointer is; the next one is input', () => {
    vi.advanceTimersByTime(USER_IDLE_AFTER_MS + 1_000);
    expect(isUserIdle()).toBe(true);
    // A page that loads under a still pointer gets one move.
    move(100);
    expect(userIdleSnapshot()).toBe(true);
    move(103);
    expect(userIdleSnapshot()).toBe(false);
  });

  it('the person coming back to the tab ends idle; an element getting the focus does not', () => {
    vi.advanceTimersByTime(USER_IDLE_AFTER_MS + 1_000);
    const field = document.createElement('input');
    document.body.append(field);
    field.focus();
    setVisibility('hidden');
    expect(userIdleSnapshot()).toBe(true);
    setVisibility('visible');
    expect(userIdleSnapshot()).toBe(false);
    vi.advanceTimersByTime(USER_IDLE_AFTER_MS + 1_000);
    fire('focus');
    expect(userIdleSnapshot()).toBe(false);
  });

  it('coming back wakes the tab, but only a hand counts as somebody at the computer', () => {
    const kinds: string[] = [];
    const stop = onUserInput((_event, kind) => kinds.push(kind));
    vi.advanceTimersByTime(60_000);
    fire('focus');
    setVisibility('visible');
    // A notification or a waking screen does both: the idle gate opens, the sign-out time goes on.
    expect(msSinceInput()).toBeLessThan(1_000);
    expect(msSinceHandsInput()).toBeGreaterThanOrEqual(60_000);
    fire('keydown');
    expect(msSinceHandsInput()).toBeLessThan(1_000);
    expect(kinds).toEqual(['presence', 'presence', 'hands']);
    stop();
  });

  it('a hidden tab goes idle too', () => {
    setVisibility('hidden');
    vi.advanceTimersByTime(USER_IDLE_AFTER_MS + 1_000);
    expect(isUserIdle()).toBe(true);
  });
});

describe('clocks', () => {
  it('a sleep runs no timer: whoever asks first after it is told "idle"', () => {
    vi.setSystemTime(Date.now() + 8 * 3_600_000);
    expect(userIdleSnapshot()).toBe(false); // the timer has not run
    expect(isUserIdle()).toBe(true);
  });

  it('the first input after a sleep still runs the return (idle, then active)', () => {
    const seen: boolean[] = [];
    const stop = onUserIdleChange((idle) => void seen.push(idle));
    vi.setSystemTime(Date.now() + 8 * 3_600_000);
    fire('keydown');
    stop();
    expect(seen).toEqual([true, false]);
  });

  it('a wall clock set back does not keep the tab awake', () => {
    vi.setSystemTime(Date.now() - 24 * 3_600_000);
    vi.advanceTimersByTime(USER_IDLE_AFTER_MS + 1_000);
    expect(isUserIdle()).toBe(true);
  });
});

describe('who waits', () => {
  it('whenUserActive: at once while active, at the first input while idle', async () => {
    const done = vi.fn();
    await whenUserActive();
    vi.advanceTimersByTime(USER_IDLE_AFTER_MS + 1_000);
    void whenUserActive().then(done);
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(done).not.toHaveBeenCalled();
    fire('keydown');
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('work may be followed for an hour of idle, no longer, and again after a return', () => {
    vi.advanceTimersByTime(USER_IDLE_AFTER_MS + 1_000);
    expect(isUserIdle()).toBe(true);
    expect(workMayPoll()).toBe(true);
    vi.advanceTimersByTime(WORK_WHILE_IDLE_LIMIT_MS);
    expect(workMayPoll()).toBe(false);
    fire('keydown');
    expect(workMayPoll()).toBe(true);
  });

  it('a listener that throws does not stop the others', () => {
    const after = vi.fn();
    const stopA = onUserIdleChange(() => {
      throw new Error('broken');
    });
    const stopB = onUserIdleChange(after);
    vi.advanceTimersByTime(USER_IDLE_AFTER_MS + 1_000);
    stopA();
    stopB();
    expect(after).toHaveBeenCalledWith(true);
  });
});

describe('an embedded frame', () => {
  it('a press inside it counts; leaving the window with no frame focused does not', () => {
    vi.advanceTimersByTime(USER_IDLE_AFTER_MS + 1_000);
    fire('blur');
    vi.advanceTimersByTime(1);
    expect(userIdleSnapshot()).toBe(true);
    const frame = document.createElement('iframe');
    document.body.append(frame);
    frame.focus();
    expect(document.activeElement).toBe(frame);
    fire('blur');
    vi.advanceTimersByTime(1);
    expect(userIdleSnapshot()).toBe(false);
    vi.advanceTimersByTime(USER_IDLE_AFTER_MS + 1_000);
    expect(userIdleSnapshot()).toBe(true);
    frame.remove();
  });
});
