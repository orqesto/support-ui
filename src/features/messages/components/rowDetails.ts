import type { MessageThread, RowDetail } from '@/services/message.service';

/**
 * True when the backend's request time limit left this detail of the row unread
 * (`search.detailsMissing`, normalised onto each row by `readThreadsBody`). Its fields then hold
 * placeholders — null name, no ticket, no labels, no preview — that must never be read as facts:
 * the row shows the detail as unknown, and nothing decides from it.
 */
export const rowDetailUnknown = (
  thread: Pick<MessageThread, 'detailsMissing'>,
  detail: RowDetail
): boolean => thread.detailsMissing?.includes(detail) === true;
