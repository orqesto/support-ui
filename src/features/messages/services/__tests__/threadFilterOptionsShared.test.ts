/**
 * The threads page's filter options are read once for the page, not once per component.
 *
 * The filter bar and the table header both call useFilterOptions; the header mounts once the list
 * arrives, so every open of the threads page asked for the message sources and the received-at
 * addresses twice — the latter ~1 s each on a large workspace (staging, 2026-10-30). Over the REAL
 * api-client; only the wire is fake.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { apiClient } from '@/lib/api-client';
import { installTransport, ok, routeAbsent, type WireHandler } from '@/test/apiTransport';
import { messageService } from '@/services/message.service';
import { getMessageSourceOptions } from '@/features/messages/services/messageSourceOptions.service';

let handler: WireHandler = routeAbsent;
let wire: ReturnType<typeof installTransport>;
beforeEach(() => {
  handler = routeAbsent;
  wire = installTransport(apiClient, (request) => handler(request));
});
afterEach(() => wire.restore());

const countGets = (path: string) => {
  const seen = { count: 0 };
  return {
    seen,
    handler: ((request) => {
      if (request.method.toLowerCase() === 'get' && request.path === path) seen.count += 1;
      if (path.endsWith('received-at-options')) {
        return ok([{ address: 'help@shop.example', ours: true, count: 3 }]);
      }
      return ok([{ id: 1, name: 'Help desk', type: 'email', active: true }]);
    }) as WireHandler,
  };
};

describe('received-at options', () => {
  it('two callers on one page ask once', async () => {
    const probe = countGets('/api/messages/received-at-options');
    handler = probe.handler;
    const [first, second] = await Promise.all([
      messageService.getReceivedAtOptions(),
      messageService.getReceivedAtOptions(),
    ]);
    await messageService.getReceivedAtOptions();
    expect(probe.seen.count).toBe(1);
    expect(first).toEqual(second);
    expect(first[0]?.address).toBe('help@shop.example');
  });

  it('a failed read is not kept: it rejects (the filter offers a retry), and the next caller asks again', async () => {
    let calls = 0;
    handler = () => {
      calls += 1;
      return calls === 1
        ? { status: 500, data: { success: false, error: 'boom' } }
        : ok([{ address: 'help@shop.example', ours: true, count: 3 }]);
    };
    await expect(messageService.getReceivedAtOptions()).rejects.toMatchObject({ timedOut: false });
    expect((await messageService.getReceivedAtOptions())[0]?.address).toBe('help@shop.example');
    expect(calls).toBe(2);
  });
});

describe('filter signals ride on the received-at answer', () => {
  const SIGNALS = { keywordReply: true, kbOutcome: false, mergedThreads: true, alsoMatched: false };

  it('the addresses and the signals are one request', async () => {
    let calls = 0;
    handler = (request) => {
      if (request.path === '/api/messages/received-at-options') calls += 1;
      return {
        status: 200,
        data: { success: true, data: [{ address: 'help@shop.example' }], signals: SIGNALS },
      };
    };
    const [signals, options] = await Promise.all([
      messageService.getFilterSignals(),
      messageService.getReceivedAtOptions(),
    ]);
    expect(await messageService.getFilterSignals()).toEqual(SIGNALS);
    expect(signals).toEqual(SIGNALS);
    expect(options[0]?.address).toBe('help@shop.example');
    expect(calls).toBe(1);
  });

  it('an older backend (no signals field) is null', async () => {
    handler = () => ok([{ address: 'help@shop.example' }]);
    expect(await messageService.getFilterSignals()).toBeNull();
  });

  // Only a 2xx answer without the field is an older backend. A failed read is every signal on,
  // as the backend answers its own failed read: a slow new backend is not an old one.
  const ALL_ON = {
    keywordReply: true,
    kbOutcome: true,
    mergedThreads: true,
    alsoMatched: true,
    lead: true,
  };

  it('the backend’s 503 timedOut (it carries no signals) is every signal on', async () => {
    handler = () => ({ status: 503, data: { success: false, timedOut: true, error: 'slow' } });
    expect(await messageService.getFilterSignals()).toEqual(ALL_ON);
  });

  it('a failed read and an absent route are every signal on; neither throws', async () => {
    handler = () => ({ status: 500, data: { success: false, error: 'boom' } });
    expect(await messageService.getFilterSignals()).toEqual(ALL_ON);
    handler = routeAbsent;
    expect(await messageService.getFilterSignals()).toEqual(ALL_ON);
  });
});

describe('received-at options over the real api-client', () => {
  it("the backend's timed-out read (503 timedOut) arrives as timed out, and is not kept", async () => {
    let calls = 0;
    handler = () => {
      calls += 1;
      return calls === 1
        ? { status: 503, data: { success: false, timedOut: true, error: 'took too long' } }
        : ok([{ address: 'help@shop.example', ours: true, count: 3 }]);
    };
    await expect(messageService.getReceivedAtOptions()).rejects.toMatchObject({ timedOut: true });
    expect((await messageService.getReceivedAtOptions())[0]?.address).toBe('help@shop.example');
  });

  it('CONTROL: an absent route (older backend) is no options, no error', async () => {
    handler = routeAbsent;
    expect(await messageService.getReceivedAtOptions()).toEqual([]);
  });
});

describe('message source options', () => {
  it('two callers ask once; a write under /api/integrations clears it', async () => {
    const probe = countGets('/api/integrations/message-sources');
    handler = probe.handler;
    await Promise.all([getMessageSourceOptions(), getMessageSourceOptions()]);
    expect(probe.seen.count).toBe(1);
    await apiClient.post('/api/integrations', {});
    await getMessageSourceOptions();
    expect(probe.seen.count).toBe(2);
  });

  it('a failed read is not kept: the next caller asks again', async () => {
    let calls = 0;
    handler = () => {
      calls += 1;
      return calls === 1
        ? { status: 500, data: { success: false, error: 'boom' } }
        : ok([{ id: 1, name: 'Help desk', type: 'email', active: true }]);
    };
    await expect(getMessageSourceOptions()).rejects.toBeTruthy();
    expect(await getMessageSourceOptions()).toHaveLength(1);
    expect(calls).toBe(2);
  });
});
