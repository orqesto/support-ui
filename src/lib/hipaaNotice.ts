import { HIPAA_OFF_TEXT, isHipaaBlocked } from '@/lib/hipaa';
import { toast } from '@/lib/toast';

/** A read is asked again by every poll and page: its message comes at most once in this time. */
const READ_QUIET_MS = 60_000;
let lastReadNotice = -Infinity;

/** Shows the one "Off in HIPAA mode" message for a refused call. Anything else: nothing. */
export const announceHipaaBlocked = (
  response: { status?: number; data?: unknown } | undefined,
  config: { method?: string; readOnly?: boolean } | undefined
): void => {
  if (!isHipaaBlocked({ status: response?.status, data: response?.data })) return;
  if ((config?.method ?? 'get').toLowerCase() === 'get' || config?.readOnly === true) {
    const now = Date.now();
    if (now - lastReadNotice < READ_QUIET_MS) return;
    lastReadNotice = now;
  }
  toast.error(HIPAA_OFF_TEXT, { id: 'hipaa-mode-blocked' });
};
