/**
 * The AI State and the three signal filters, from a link to the request.
 *
 * A link's `aiState` is read for the backend that answers (its `signals`, from the shared
 * received-at answer): an old `needs_review` link lists every review-flagged thread on a new
 * backend (Review Focus 1); several values keep the first one an older backend knows (Review
 * Focus 4). Only a 2xx answer without `signals` is an older backend: a failed or slow read (the
 * backend's own 503 timedOut carries no `signals`) keeps every value, and the first fetch waits
 * for the read at most FILTER_SIGNALS_WAIT_MS. Each param goes out once, and the old booleans never do.
 */
import { render, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/hooks/useCurrentOrgCode', () => ({ useCurrentOrgCode: () => 'ADM' }));

import { apiClient } from '@/lib/api-client';
import { installTransport, ok, routeAbsent, type WireHandler } from '@/test/apiTransport';
import { useMessagesUrlSync } from '@/features/messages/hooks/useMessagesUrlSync';
import { FILTER_SIGNALS_WAIT_MS } from '@/features/messages/hooks/readFilterSignals';
import { threadApiFilters } from '@/features/messages/hooks/threadApiFilters';
import { buildSharedFilters } from '@/features/messages/components/kanbanSharedFilters';
import { buildContactsApiFilters } from '@/features/messages/components/contactsApiFilters';
import { defaultFilters, useMessagesStore } from '@/features/messages/stores/messagesStore';

/** A backend that serves the thread signals (it sends `lead`). */
const SIGNALS = {
  keywordReply: true,
  kbOutcome: true,
  mergedThreads: true,
  alsoMatched: true,
  lead: true,
};
const RECEIVED_AT = '/api/messages/received-at-options';

// The real service over the real api-client: only the wire is fake, so the 503 and the answer
// without `signals` reach the hook exactly as the backend sends them.
let handler: WireHandler = routeAbsent;
let wire: ReturnType<typeof installTransport>;
let receivedAtReads = 0;
const onWire: WireHandler = (request) => {
  if (request.path === RECEIVED_AT) receivedAtReads += 1;
  return handler(request);
};

let search = '';
const fetchMessages = vi.fn(() => Promise.resolve());
const Probe = () => {
  useMessagesUrlSync({
    urlSyncedRef: { current: false },
    fetchedMessageIdRef: { current: null },
    fetchMessages,
    selectedMessage: null,
    setSelectedMessage: () => undefined,
  });
  search = useLocation().search;
  return null;
};
const mount = (url: string) =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Probe />
    </MemoryRouter>
  );
const filters = () => useMessagesStore.getState().filters;
const urlAiState = () => new URLSearchParams(search).get('aiState');

beforeEach(() => {
  search = '';
  receivedAtReads = 0;
  fetchMessages.mockClear();
  handler = routeAbsent;
  wire = installTransport(apiClient, onWire);
  useMessagesStore.getState().setFilters({ ...defaultFilters });
});
afterEach(() => wire.restore());

describe('a link’s AI State, read for the backend that answers', () => {
  it('a backend that serves the signals: an old needs_review link opens Needs review', async () => {
    handler = () => ({ status: 200, data: { success: true, data: [], signals: SIGNALS } });
    mount('/threads?lifecycle=all&aiState=needs_review');
    await waitFor(() => expect(filters().aiState).toBe('review'));
    await waitFor(() => expect(urlAiState()).toBe('review'));
  });

  it('older backend (a 2xx answer without signals): several values keep the first it knows', async () => {
    handler = () => ok([]);
    mount('/threads?lifecycle=all&aiState=suggestion,lead');
    await waitFor(() => expect(filters().aiState).toBe('lead'));
    await waitFor(() => expect(urlAiState()).toBe('lead'));
  });

  it('older backend (signals without lead): several values keep the first it knows', async () => {
    const { lead: _lead, ...unserved } = SIGNALS;
    handler = () => ({ status: 200, data: { success: true, data: [], signals: unserved } });
    mount('/threads?lifecycle=all&aiState=suggestion,lead');
    await waitFor(() => expect(filters().aiState).toBe('lead'));
    await waitFor(() => expect(urlAiState()).toBe('lead'));
  });

  it('🔴 the backend’s own 503 timedOut (no signals) keeps every value, in the URL and the request', async () => {
    handler = () => ({ status: 503, data: { success: false, timedOut: true, error: 'slow' } });
    mount('/threads?lifecycle=all&aiState=review,lead');
    await waitFor(() => expect(fetchMessages).toHaveBeenCalled());
    expect(filters().aiState).toBe('review,lead');
    await waitFor(() => expect(urlAiState()).toBe('review,lead'));
    expect(threadApiFilters(filters(), false).aiState).toBe('review,lead');
  });

  it('any other failed read keeps every value too', async () => {
    handler = () => ({ status: 500, data: { success: false, error: 'boom' } });
    mount('/threads?lifecycle=all&aiState=review,lead');
    await waitFor(() => expect(fetchMessages).toHaveBeenCalled());
    expect(filters().aiState).toBe('review,lead');
  });

  it(
    'a slow read holds the first fetch for at most the wait, then keeps every value',
    async () => {
      handler = () => new Promise(() => undefined); // never answers
      const started = Date.now();
      mount('/threads?lifecycle=all&aiState=review,lead');
      await waitFor(() => expect(fetchMessages).toHaveBeenCalled(), {
        timeout: FILTER_SIGNALS_WAIT_MS + 1500,
      });
      expect(Date.now() - started).toBeLessThan(FILTER_SIGNALS_WAIT_MS + 1500);
      expect(filters().aiState).toBe('review,lead');
      expect(receivedAtReads).toBe(1);
    },
    FILTER_SIGNALS_WAIT_MS + 5000
  );

  it('an unmount during the read does not write the store', async () => {
    let answer: (value: { status: number; data: unknown }) => void = () => undefined;
    handler = () => new Promise((resolve) => (answer = resolve));
    const view = mount('/threads?lifecycle=all&aiState=review,lead');
    await waitFor(() => expect(receivedAtReads).toBe(1));
    view.unmount();
    useMessagesStore.getState().setFilters({ ...defaultFilters, lifecycle: 'resolved' });
    answer({ status: 200, data: { success: true, data: [], signals: SIGNALS } });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(filters().lifecycle).toBe('resolved');
    expect(filters().aiState).toBe('all');
    expect(fetchMessages).not.toHaveBeenCalled();
  });

  it('CONTROL: a link with no AI State does not read the signals', async () => {
    mount('/threads?lifecycle=all');
    await waitFor(() => expect(new URLSearchParams(search).get('lifecycle')).toBe('all'));
    expect(receivedAtReads).toBe(0);
  });
});

describe('the signal filters survive the URL', () => {
  it('reads and writes KB, merged threads and also matched', async () => {
    mount('/threads?lifecycle=all&kbOutcome=saved&hasMergedThreads=true&alsoMatchedTeam=true');
    await waitFor(() =>
      expect(filters()).toMatchObject({
        kbOutcome: 'saved',
        hasMergedThreads: true,
        alsoMatchedTeam: true,
      })
    );
    await waitFor(() => {
      const params = new URLSearchParams(search);
      expect(params.get('kbOutcome')).toBe('saved');
      expect(params.get('hasMergedThreads')).toBe('true');
      expect(params.get('alsoMatchedTeam')).toBe('true');
    });
  });

  it('an unknown KB outcome is dropped', async () => {
    mount('/threads?lifecycle=all&kbOutcome=weird');
    await waitFor(() => expect(new URLSearchParams(search).get('lifecycle')).toBe('all'));
    expect(filters().kbOutcome).toBe('all');
  });
});

describe('the request: one param each, no old booleans', () => {
  const set = {
    ...defaultFilters,
    aiState: 'review,needs_info,lead,bot_handled,contradiction',
    kbOutcome: 'saved_cleaned',
    hasMergedThreads: true,
    alsoMatchedTeam: true,
  };
  const OLD_BOOLEANS = [
    'needsHumanReview',
    'showNeedsInfo',
    'aiSuggested',
    'botHandled',
    'isLead',
    'hasContradiction',
  ];

  it.each([
    ['list', threadApiFilters(set, false)],
    ['board', buildSharedFilters(set)],
    ['contacts', buildContactsApiFilters(set)],
  ])('%s', (_surface, api) => {
    expect(api).toMatchObject({
      aiState: 'review,needs_info,lead,bot_handled,contradiction',
      kbOutcome: 'saved_cleaned',
      hasMergedThreads: 'true',
      alsoMatchedTeam: 'true',
    });
    for (const name of OLD_BOOLEANS) expect(api[name]).toBeUndefined();
  });

  it('CONTROL: unset, none of the new params is sent', () => {
    const api = threadApiFilters(defaultFilters, false);
    expect(api.kbOutcome).toBeUndefined();
    expect(api.hasMergedThreads).toBeUndefined();
    expect(api.alsoMatchedTeam).toBeUndefined();
  });
});
