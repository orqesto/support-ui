import type { ReactNode } from 'react';
import { useWakeCheck } from '@/components/shared/useWakeCheck';
import { isOutgoingEvent } from '@/lib/messageHelpers';
import { messageService } from '@/services/message.service';
import type { Message } from '@/types';
import { incrementalCursor, unseenEvents } from '../threadNewEvents';
import { THREAD_PAGE } from './detailConstants';
import type { useThreadEvents } from './useThreadEvents';

/** Writes that neither reach the customer nor decide anything about the thread. */
const HARMLESS =
  /^\/(read|notes|kb-|compose-reply|suggested-answer|analyze|reprocess|check-contradiction|contradiction)/;

export const concernsThread = (id: number, path: string, data: unknown): boolean => {
  const own = `/api/messages/${id}`;
  if (path === own) return true;
  if (path.startsWith(`${own}/`)) return !HARMLESS.test(path.slice(own.length));
  if (path === `/api/assignments/messages/${id}/assign`) return true;
  const ids = (data as { ids?: unknown } | null | undefined)?.ids;
  return (
    path === '/api/messages/bulk' &&
    Array.isArray(ids) &&
    ids.some((one) => String(one) === `${id}`)
  );
};

/** What is new against what was on screen, in words; null for nothing. */
const changeOf = async (
  message: Message,
  shown: ReturnType<typeof useThreadEvents>['threadMessages']
): Promise<string | null> => {
  const after = incrementalCursor(shown, message.id);
  const limit = Math.max(THREAD_PAGE, shown.length);
  const [header, rows] = await Promise.all([
    messageService.getById(message.id),
    (after === null
      ? messageService.getThreadMessages(message.id, { limit })
      : messageService.getThreadMessagesAfter(message.id, after, limit)
    ).then((res) => res.data ?? []),
  ]);
  const fresh = unseenEvents(shown, rows).filter((event) => event.type !== 'note');
  if (fresh.some((event) => !isOutgoingEvent(event))) return 'A new message arrived';
  if (fresh.length > 0) return 'A reply or an update was added';
  const now = header.data;
  if (!now) return null;
  if (now.status !== message.status) return 'The status changed';
  if ((now.assigneeId ?? null) !== (message.assigneeId ?? null)) return 'The assignee changed';
  if ((now.departmentId ?? null) !== (message.departmentId ?? null)) return 'The team changed';
  return null;
};

/** The open thread is read again at the first input after idle; see lib/wakeCheck. */
export const useThreadWakeCheck = (
  message: Message,
  thread: ReturnType<typeof useThreadEvents>
): ReactNode =>
  useWakeCheck({
    concerns: (path, data) => concernsThread(message.id, path, data),
    check: async () => {
      // Not loaded yet: nothing on screen to be out of date.
      if (thread.threadEventsFor !== message.id) return null;
      const change = await changeOf(message, thread.threadMessages);
      if (change !== null) {
        thread.setThreadRefreshKey((key) => key + 1);
        thread.rereadHeaderRef.current?.();
      }
      return change;
    },
  });
