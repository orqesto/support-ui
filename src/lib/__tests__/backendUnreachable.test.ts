/**
 * `backendUnreachableSince`: the socket manager's sign that the views' mount reads failed (no answer,
 * or 502/503/504), so a prompt first connect must re-read. A cancel and an ordinary refusal are not.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { handleResponseError } from '@/lib/api-client';
import {
  backendUnreachableSince,
  resetBackendUnreachableForTests,
} from '@/lib/backendReachability';

const fail = (error: unknown) => handleResponseError(error).catch(() => undefined);

beforeEach(() => resetBackendUnreachableForTests());

describe('backendUnreachableSince', () => {
  it('no answer at all (network down) counts', async () => {
    const since = Date.now();
    await fail({ message: 'Network Error', code: 'ERR_NETWORK', config: {} });
    expect(backendUnreachableSince(since)).toBe(true);
  });

  it.each([502, 503, 504])('a %i from the proxy counts', async (status) => {
    const since = Date.now();
    await fail({ response: { status, data: {} }, config: {} });
    expect(backendUnreachableSince(since)).toBe(true);
  });

  it('a cancelled request and a 404 or 400 do not (control)', async () => {
    const since = Date.now();
    await fail({ code: 'ERR_CANCELED', message: 'canceled', config: {} });
    await fail({ response: { status: 404, data: {} }, config: {} });
    await fail({ response: { status: 400, data: {} }, config: {} });
    expect(backendUnreachableSince(since)).toBe(false);
  });

  it('a failure before `since` does not count for a socket made after it', async () => {
    await fail({ message: 'Network Error', config: {} });
    expect(backendUnreachableSince(Date.now() + 1)).toBe(false);
  });
});
