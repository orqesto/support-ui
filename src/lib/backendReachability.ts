import { getErrorStatus } from '@/lib/errorMessages';

/**
 * When a request last found the backend unreachable: no answer at all (not a cancel), or 502/503/504
 * from the proxy. The api-client notes every failed request here; the socket manager reads it: a
 * FIRST connect after such a failure re-reads the views, whose own mount reads failed (a page
 * opened during a backend restart). A leaf module, so neither has to import the other for it.
 */
let backendUnreachableAt = Number.NEGATIVE_INFINITY;
const UNREACHABLE_STATUSES = new Set([502, 503, 504]);
export const noteIfUnreachable = (error: unknown): void => {
  if (typeof error !== 'object' || error === null) return;
  if ((error as { code?: unknown }).code === 'ERR_CANCELED') return;
  const status = getErrorStatus(error);
  if (status === undefined || UNREACHABLE_STATUSES.has(status)) backendUnreachableAt = Date.now();
};
/** Whether a request found the backend unreachable at or after `since` (ms epoch). */
export const backendUnreachableSince = (since: number): boolean => backendUnreachableAt >= since;
/** Tests only. */
export const resetBackendUnreachableForTests = (): void => {
  backendUnreachableAt = Number.NEGATIVE_INFINITY;
};
