/**
 * The AI State and the three signal filters, from a link to the request.
 *
 * A link's `aiState` is read for the backend that answers (its `signals`, from the shared
 * received-at answer): an old `needs_review` link lists every review-flagged thread on a new
 * backend (Review Focus 1); several values keep the first one an older backend knows (Review
 * Focus 4). Each param goes out once, and the old booleans never do.
 */
import { render, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const getFilterSignals = vi.fn<() => Promise<unknown>>();
vi.mock('@/hooks/useCurrentOrgCode', () => ({ useCurrentOrgCode: () => 'ADM' }));
vi.mock('@/services/message.service', () => ({
  messageService: { getById: vi.fn(), getFilterSignals: () => getFilterSignals() },
}));

import { useMessagesUrlSync } from '@/features/messages/hooks/useMessagesUrlSync';
import { threadApiFilters } from '@/features/messages/hooks/threadApiFilters';
import { buildSharedFilters } from '@/features/messages/components/kanbanSharedFilters';
import { buildContactsApiFilters } from '@/features/messages/components/contactsApiFilters';
import { REVIEW_FAMILY_VALUES } from '@/features/messages/components/aiStateOptions';
import { defaultFilters, useMessagesStore } from '@/features/messages/stores/messagesStore';

const SIGNALS = { keywordReply: true, kbOutcome: true, mergedThreads: true, alsoMatched: true };

let search = '';
const Probe = () => {
  useMessagesUrlSync({
    urlSyncedRef: { current: false },
    fetchedMessageIdRef: { current: null },
    fetchMessages: () => Promise.resolve(),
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

beforeEach(() => {
  search = '';
  getFilterSignals.mockReset();
  useMessagesStore.getState().setFilters({ ...defaultFilters });
});

describe('a link’s AI State, read for the backend that answers', () => {
  it('new backend: an old needs_review link opens every review-family value', async () => {
    getFilterSignals.mockResolvedValue(SIGNALS);
    mount('/threads?lifecycle=all&aiState=needs_review');
    await waitFor(() => expect(filters().aiState).toBe(REVIEW_FAMILY_VALUES.join(',')));
    await waitFor(() =>
      expect(new URLSearchParams(search).get('aiState')).toBe(REVIEW_FAMILY_VALUES.join(','))
    );
  });

  it('older backend: several values keep the first one it knows', async () => {
    getFilterSignals.mockResolvedValue(null);
    mount('/threads?lifecycle=all&aiState=review,lead');
    await waitFor(() => expect(filters().aiState).toBe('lead'));
  });

  it('CONTROL: a link with no AI State does not ask for the signals', async () => {
    mount('/threads?lifecycle=all');
    await waitFor(() => expect(new URLSearchParams(search).get('lifecycle')).toBe('all'));
    expect(getFilterSignals).not.toHaveBeenCalled();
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
