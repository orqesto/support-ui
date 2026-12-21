import { messageService } from '@/services/message.service';
import type { FilterSignals } from '@/features/messages/components/aiStateOptions';

/**
 * How long the first list fetch of a link with an AI State, or a saved view naming one, waits for
 * the workspace's signals. The read is the shared `received-at-options` one (no request of its
 * own), and the backend answers within 2 s (FILTER_SIGNALS_DEADLINE_MS, past which it offers every
 * signal): past this the list goes ahead as if every signal were on.
 */
export const FILTER_SIGNALS_WAIT_MS = 2000;

/**
 * The signals, or `undefined` when they did not land within `capMs` (then: every signal on, and
 * an older backend is narrowed later, when its answer lands — `reconcileSignalFilters`).
 */
export const readFilterSignals = async (
  capMs: number = FILTER_SIGNALS_WAIT_MS
): Promise<FilterSignals | null | undefined> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const capped = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), capMs);
  });
  try {
    return await Promise.race([messageService.getFilterSignals(), capped]);
  } finally {
    clearTimeout(timer);
  }
};
