/** The first write after idle waits for the open record to be read again; through the real client. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { replyCollisionQuestion } from '@/lib/apiError';
import { apiClient } from '@/lib/api-client';
import { startUserIdleWatch, stopUserIdleWatch } from '@/lib/userIdle';
import { openRecord, WAKE_CHECK_LIMIT_MS } from '@/lib/wakeCheck';
import { resetIdleGate } from '@/lib/idleGate';
import { useAuthStore } from '@/stores/authStore';

let requests: string[];
const transport = apiClient.defaults.adapter;
let close: () => void;
const check = vi.fn<() => Promise<string | null>>();
const ask = vi.fn<(change: string) => Promise<boolean>>();
const later = <Value>(ms: number, value: Value) =>
  new Promise<Value>((resolve) => setTimeout(() => resolve(value), ms));
const goIdle = () => vi.advanceTimersByTimeAsync(11 * 60_000);
const touch = () =>
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true }));
const paths = () => requests;

beforeEach(() => {
  vi.useFakeTimers();
  requests = [];
  apiClient.defaults.adapter = (config) => {
    requests.push(`${config.method?.toUpperCase()} ${config.url}`);
    return Promise.resolve({ data: {}, status: 200, statusText: 'OK', headers: {}, config });
  };
  useAuthStore.setState({ isAuthenticated: false, user: { id: 1 } as never });
  check.mockReset().mockResolvedValue(null);
  ask.mockReset().mockResolvedValue(true);
  startUserIdleWatch();
  close = openRecord({
    concerns: (path) => /messages\/(5\/(?!notes)|bulk)/.test(path),
    check,
    ask,
  });
});
afterEach(() => {
  close();
  stopUserIdleWatch();
  resetIdleGate();
  apiClient.defaults.adapter = transport;
  vi.useRealTimers();
});

describe('the first write after idle', () => {
  it('Ctrl+Enter as the first key: the reply waits; a new message is asked about, then it goes', async () => {
    await goIdle();
    check.mockImplementation(() => later(300, 'A new message arrived'));
    touch();
    const first = apiClient.post('/api/messages/5/reply', {}).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(replyCollisionQuestion(await first)).toBe(
      'A new message arrived while you were away. Send anyway?'
    );
    expect(paths()).toEqual([]);
    const again = apiClient.post('/api/messages/5/reply', {});
    await vi.advanceTimersByTimeAsync(10);
    await again;
    expect(paths()).toEqual(['POST /api/messages/5/reply']);
  });

  it('nothing changed: it goes out after the read, unasked', async () => {
    check.mockImplementation(() => later(300, null));
    await goIdle();
    touch();
    const write = apiClient.post('/api/messages/5/resolve', {});
    await vi.advanceTimersByTimeAsync(200);
    expect(paths()).toEqual([]);
    await vi.advanceTimersByTimeAsync(200);
    await write;
    expect(ask).not.toHaveBeenCalled();
    expect(paths()).toEqual(['POST /api/messages/5/resolve']);
  });

  it.each([
    [
      'a check that never answers',
      () => new Promise<string | null>(() => undefined),
      WAKE_CHECK_LIMIT_MS,
    ],
    ['a check that fails', () => Promise.reject(new Error('x')), 0],
  ])('%s does not block it', async (_name, run, limit) => {
    check.mockImplementation(run);
    await goIdle();
    touch();
    const write = apiClient.post('/api/messages/5/close', {});
    await vi.advanceTimersByTimeAsync(limit + 50);
    await write;
    expect(paths()).toEqual(['POST /api/messages/5/close']);
  });

  it('changed: asked once for the writes of one action; "no" sends none of them', async () => {
    check.mockImplementation(() => later(100, 'The status changed'));
    ask.mockImplementation(() => later(500, false));
    await goIdle();
    touch();
    const writes = Promise.allSettled([
      apiClient.patch('/api/assignments/messages/5/assign', {}),
      apiClient.post('/api/messages/5/close', {}),
    ]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect((await writes).map((entry) => entry.status)).toEqual(['rejected', 'rejected']);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(paths()).toEqual([]);
  });

  it('changed and "yes": it goes out', async () => {
    check.mockResolvedValue('The status changed');
    await goIdle();
    touch();
    const write = apiClient.post('/api/messages/bulk', { ids: ['5', '6'] });
    await vi.advanceTimersByTimeAsync(50);
    await write;
    expect(ask).toHaveBeenCalledTimes(1);
    expect(paths()).toEqual(['POST /api/messages/bulk']);
  });

  it('not held: other records, notes, and any write once the change was on screen a while', async () => {
    check.mockResolvedValue('The status changed');
    await goIdle();
    touch();
    const others = Promise.all([
      apiClient.post('/api/messages/6/close', {}),
      apiClient.post('/api/messages/5/notes', {}),
    ]);
    await vi.advanceTimersByTimeAsync(20);
    await others;
    await vi.advanceTimersByTimeAsync(2_000);
    const late = apiClient.post('/api/messages/5/close', {});
    await vi.advanceTimersByTimeAsync(20);
    await late;
    expect(ask).not.toHaveBeenCalled();
    expect(paths()).toHaveLength(3);
  });

  it('control: a tab that was not idle checks nothing', async () => {
    touch();
    const write = apiClient.post('/api/messages/5/close', {});
    await vi.advanceTimersByTimeAsync(20);
    await write;
    expect(check).not.toHaveBeenCalled();
  });
});
