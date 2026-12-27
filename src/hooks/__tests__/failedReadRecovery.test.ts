/**
 * The shared rule behind the three bells: a failed read gets ONE re-read per failure run, at the
 * first connect when that comes first, else after a spread delay (or the wait a 429 names).
 *
 * Before: a read that failed after the socket had connected (a workspace switch, a re-read on a
 * notification) waited for the next reconnect or notification, so a quiet tab kept an empty bell.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFailedReadRecovery } from '../failedReadRecovery';

const refused = (fields: Record<string, unknown> = { status: 500 }) =>
  Object.assign(new Error('refused'), fields);

let reread: ReturnType<typeof vi.fn<() => void>>;
let recovery: ReturnType<typeof createFailedReadRecovery>;
/** One read that fails: what a bell does when its read is refused. */
const failRead = (error: unknown = refused()) => {
  recovery.failed(recovery.started(), error, reread);
};
const succeedRead = () => recovery.succeeded(recovery.started());

beforeEach(() => {
  vi.useFakeTimers();
  reread = vi.fn<() => void>();
  recovery = createFailedReadRecovery();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('a failed read with no connect to re-read it', () => {
  it('re-reads once after 10-20 s, never at once', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    failRead();
    expect(reread).not.toHaveBeenCalled();
    vi.advanceTimersByTime(14_999);
    expect(reread).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(reread).toHaveBeenCalledTimes(1);
  });

  it.each([
    [0, 10_000],
    [0.999, 19_990],
  ])('the delay is spread: random %s waits %s ms', (random, wait) => {
    vi.spyOn(Math, 'random').mockReturnValue(random);
    failRead();
    vi.advanceTimersByTime(wait - 1);
    expect(reread).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(reread).toHaveBeenCalledTimes(1);
  });

  it('a 429 that names 60 s (body retryAfter) waits at least 60 s', () => {
    failRead(refused({ status: 429, data: { retryAfter: 60 } }));
    vi.advanceTimersByTime(59_999);
    expect(reread).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(reread).toHaveBeenCalledTimes(1);
  });

  it('a wait named as an HTTP date is honoured too', () => {
    const at = new Date(Date.now() + 90_000).toUTCString();
    failRead(refused({ status: 429, data: { retryAfter: at } }));
    vi.advanceTimersByTime(89_000);
    expect(reread).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1_000);
    expect(reread).toHaveBeenCalledTimes(1);
  });

  it('a named wait is capped at 5 minutes', () => {
    failRead(refused({ status: 429, data: { retryAfter: 3_600 } }));
    vi.advanceTimersByTime(299_999);
    expect(reread).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(reread).toHaveBeenCalledTimes(1);
  });

  it('the re-read failing too schedules nothing more', () => {
    failRead();
    vi.advanceTimersByTime(20_000);
    expect(reread).toHaveBeenCalledTimes(1);
    failRead();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(3_600_000);
    expect(reread).toHaveBeenCalledTimes(1);
  });

  it('after a success, the next failure is recovered again', () => {
    failRead();
    vi.advanceTimersByTime(20_000);
    succeedRead();
    failRead();
    vi.advanceTimersByTime(20_000);
    expect(reread).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['a read succeeded', succeedRead],
    ['a fresh read started (a reconnect, a scope switch)', () => recovery.started()],
    ['the bell unmounted', () => recovery.cancel()],
  ])('the wait is dropped when %s', (_, act) => {
    failRead();
    act();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(3_600_000);
    expect(reread).not.toHaveBeenCalled();
  });

  it('a cancelled read is not a failure', () => {
    failRead(refused({ code: 'ERR_CANCELED' }));
    expect(vi.getTimerCount()).toBe(0);
    expect(reread).not.toHaveBeenCalled();
  });
});

describe('a failed read and the first connect', () => {
  it('the connect re-reads it and the delayed re-read never fires', () => {
    failRead();
    expect(recovery.firstConnected()).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(3_600_000);
    expect(reread).not.toHaveBeenCalled();
  });

  it('the connect re-read failing too schedules nothing', () => {
    failRead();
    expect(recovery.firstConnected()).toBe(true);
    failRead();
    expect(vi.getTimerCount()).toBe(0);
    expect(recovery.firstConnected()).toBe(false);
  });

  it('connected while the read was on its way, then it failed: one re-read at once, no timer', () => {
    const read = recovery.started();
    expect(recovery.firstConnected()).toBe(false);
    recovery.failed(read, refused(), reread);
    expect(reread).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a read that succeeded re-reads nothing on the connect', () => {
    succeedRead();
    expect(recovery.firstConnected()).toBe(false);
  });

  it('a success after a spent recovery arms it again', () => {
    failRead();
    expect(recovery.firstConnected()).toBe(true);
    failRead(); // the connect's re-read fails too: spent
    succeedRead();
    failRead();
    expect(recovery.firstConnected()).toBe(true);
  });
});

describe('only the latest read counts', () => {
  it('overlapping A and B, connect, A succeeds, B fails: one re-read', () => {
    const readA = recovery.started();
    const readB = recovery.started();
    expect(recovery.firstConnected()).toBe(false);
    recovery.succeeded(readA);
    recovery.failed(readB, refused(), reread);
    expect(reread).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('overlapping A and B, connect, B succeeds, A fails: nothing', () => {
    const readA = recovery.started();
    const readB = recovery.started();
    expect(recovery.firstConnected()).toBe(false);
    recovery.succeeded(readB);
    recovery.failed(readA, refused(), reread);
    expect(reread).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a read that fails after cancel (unmount) re-reads nothing and arms no timer', () => {
    const read = recovery.started();
    expect(recovery.firstConnected()).toBe(false);
    recovery.cancel();
    recovery.failed(read, refused(), reread);
    expect(reread).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
