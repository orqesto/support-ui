import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from '@/lib/api-client';
import { resetIdleGate } from '@/lib/idleGate';
import { startUserIdleWatch, stopUserIdleWatch } from '@/lib/userIdle';
import { messageService } from '@/services/message.service';
import { useAuthStore } from '@/stores/authStore';
import type { Message } from '@/types';
import { concernsThread, useThreadWakeCheck } from '../useThreadWakeCheck';
import type { useThreadEvents } from '../useThreadEvents';

const message = { id: 5, status: 'open', assigneeId: null, departmentId: 1 } as unknown as Message;
const refresh = vi.fn();
const reread = vi.fn();
const shown = [{ id: 10, type: 'inbound' }];
let requests: string[];
const transport = apiClient.defaults.adapter;
const thread = {
  threadEventsFor: 5,
  threadMessages: shown,
  setThreadRefreshKey: refresh,
  rereadHeaderRef: { current: reread },
} as unknown as ReturnType<typeof useThreadEvents>;
const Probe = () => <>{useThreadWakeCheck(message, thread)}</>;

beforeEach(() => {
  vi.useFakeTimers();
  refresh.mockReset();
  reread.mockReset();
  requests = [];
  apiClient.defaults.adapter = (config) => {
    requests.push(`${config.method?.toUpperCase()} ${config.url}`);
    return Promise.resolve({ data: {}, status: 200, statusText: 'OK', headers: {}, config });
  };
  useAuthStore.setState({ isAuthenticated: false, user: { id: 1 } as never });
  startUserIdleWatch();
});
afterEach(() => {
  stopUserIdleWatch();
  resetIdleGate();
  apiClient.defaults.adapter = transport;
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const serve = (header: object, rows: object[]) => {
  vi.spyOn(messageService, 'getById').mockResolvedValue({
    data: { ...message, ...header },
  } as never);
  const events = { data: [...shown, ...rows] } as never;
  vi.spyOn(messageService, 'getThreadMessages').mockResolvedValue(events);
  vi.spyOn(messageService, 'getThreadMessagesAfter').mockResolvedValue(events);
};
const closeFirstThing = async () => {
  render(<Probe />);
  await act(() => vi.advanceTimersByTimeAsync(11 * 60_000));
  const write = apiClient.post('/api/messages/5/close', {}).then(
    () => 'sent',
    (error: Error) => error.message
  );
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'e' }));
  await act(() => vi.advanceTimersByTimeAsync(200));
  return { write };
};
const settled = async ({ write }: { write: Promise<string> }) => {
  await act(() => vi.advanceTimersByTimeAsync(200));
  return write;
};

describe('the open thread at the first input after idle', () => {
  it.each([
    ['A new message arrived', {}, [{ id: 11, type: 'inbound' }]],
    ['The status changed', { status: 'resolved' }, []],
    ['The assignee changed', { assigneeId: 3 }, []],
    ['The team changed', { departmentId: 2 }, []],
  ])('%s: shown, asked, and "no" sends nothing', async (change, header, rows) => {
    serve(header, rows);
    const write = await closeFirstThing();
    expect(screen.getByRole('dialog')).toHaveTextContent(change);
    expect(refresh).toHaveBeenCalled();
    expect(reread).toHaveBeenCalled();
    act(() => screen.getByRole('button', { name: 'Cancel' }).click());
    expect(await settled(write)).toMatch(/^Not done/);
    expect(requests).toEqual([]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('"Continue" sends it', async () => {
    serve({ status: 'resolved' }, []);
    const write = await closeFirstThing();
    act(() => screen.getByRole('button', { name: 'Continue' }).click());
    expect(await settled(write)).toBe('sent');
    expect(requests).toHaveLength(1);
  });

  it('nothing new, or only a note: sent without a question', async () => {
    serve({}, [{ id: 12, type: 'note' }]);
    expect(await settled(await closeFirstThing())).toBe('sent');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(refresh).not.toHaveBeenCalled();
  });
});

it('which writes are about the thread', () => {
  const about = (path: string, data?: unknown) => concernsThread(5, path, data);
  for (const path of ['reply', 'resolve', 'close', 'status', 'merge', 'manual-route'])
    expect(about(`/api/messages/5/${path}`)).toBe(true);
  expect(about('/api/assignments/messages/5/assign')).toBe(true);
  expect(about('/api/messages/bulk', { ids: ['5'] })).toBe(true);
  expect(about('/api/messages/bulk', { ids: ['6'] })).toBe(false);
  for (const path of ['read', 'notes', 'compose-reply', 'analyze'])
    expect(about(`/api/messages/5/${path}`)).toBe(false);
  expect(about('/api/messages/55/close')).toBe(false);
});
