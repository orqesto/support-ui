/**
 * Old links and views keep working (thread signals design §5.5, owner Q2; plan Task 11): a
 * bookmarked `?aiState=rule_reply_ready`, the filters this browser stored (`messages-filters`) and
 * its local views (`odly-inbox-saved-views`) are rewritten to the served values by the backend's own
 * rules (migrateSignalFilters), once: a second read changes nothing.
 */
import { render, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TAB_WORKSPACE_KEY } from '@/lib/tabWorkspace';

vi.mock('@/hooks/useCurrentOrgCode', () => ({ useCurrentOrgCode: () => 'ADM' }));

const service = vi.hoisted(() => ({
  list: vi.fn(),
  save: vi.fn(),
  remove: vi.fn(),
  rename: vi.fn(),
}));
vi.mock('@/features/messages/services/savedView.service', () => ({ savedViewService: service }));

import { apiClient } from '@/lib/api-client';
import { installTransport, ok, routeAbsent, type WireHandler } from '@/test/apiTransport';
import { useMessagesUrlSync } from '@/features/messages/hooks/useMessagesUrlSync';
import { defaultFilters, useMessagesStore } from '@/features/messages/stores/messagesStore';
import {
  loadSavedViews,
  readLocalSavedViews,
  viewPatch,
} from '../../components/filters/savedViews';

const SERVED = {
  keywordReply: true,
  kbOutcome: true,
  mergedThreads: true,
  alsoMatched: true,
  lead: true,
};

let handler: WireHandler = routeAbsent;
let wire: ReturnType<typeof installTransport>;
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
const param = (name: string) => new URLSearchParams(search).get(name);

beforeEach(() => {
  search = '';
  fetchMessages.mockClear();
  handler = routeAbsent;
  wire = installTransport(apiClient, (request) => handler(request));
  useMessagesStore.getState().setFilters({ ...defaultFilters });
});
afterEach(() => wire.restore());

describe('an old link', () => {
  it('?aiState=rule_reply_ready opens Suggestion made by a keyword rule', async () => {
    handler = () => ({ status: 200, data: { success: true, data: [], signals: SERVED } });
    mount('/threads?lifecycle=all&aiState=rule_reply_ready');
    await waitFor(() =>
      expect(filters()).toMatchObject({ aiState: 'suggestion', madeBy: 'keyword_rule' })
    );
    await waitFor(() => expect(param('aiState')).toBe('suggestion'));
    expect(param('madeBy')).toBe('keyword_rule');
  });

  it('a new link round-trips its Made by', async () => {
    handler = () => ({ status: 200, data: { success: true, data: [], signals: SERVED } });
    mount('/threads?lifecycle=all&aiState=auto_handled,review&madeBy=ai');
    await waitFor(() =>
      expect(filters()).toMatchObject({ aiState: 'auto_handled,review', madeBy: 'ai' })
    );
    await waitFor(() => expect(param('madeBy')).toBe('ai'));
  });

  it('an unknown Made by is dropped', async () => {
    handler = () => ({ status: 200, data: { success: true, data: [], signals: SERVED } });
    mount('/threads?lifecycle=all&aiState=suggestion&madeBy=robot');
    await waitFor(() => expect(filters().aiState).toBe('suggestion'));
    expect(filters().madeBy).toBe('all');
  });

  it('an older backend (2xx without signals): Needs review is the value it knows (needs_review)', async () => {
    handler = () => ok([]);
    mount('/threads?lifecycle=all&aiState=review');
    await waitFor(() => expect(filters().aiState).toBe('needs_review'));
  });
});

describe('this browser’s stored filters', () => {
  const openTab = (orgId: number) => {
    window.sessionStorage.clear();
    window.sessionStorage.setItem(TAB_WORKSPACE_KEY, String(orgId));
  };
  const load = async () => {
    vi.resetModules();
    const store = await import('@/features/messages/stores/messagesStore');
    return store.useMessagesStore;
  };

  it('an old AI State in `messages-filters` reloads as the served values, and again the same', async () => {
    window.localStorage.clear();
    openTab(7);
    let store = await load();
    store.getState().setFilters({ aiState: 'rule_reply_ready,needs_info', negate: 'aiState' });

    openTab(7);
    store = await load();
    expect(store.getState().filters).toMatchObject({
      aiState: 'suggestion',
      madeBy: 'keyword_rule',
      negate: 'aiState',
    });
    const first = store.getState().filters;

    openTab(7);
    store = await load();
    expect(store.getState().filters).toEqual(first);
  });
});

describe('saved views', () => {
  const KEY = 'odly-inbox-saved-views';
  beforeEach(() => {
    window.localStorage.clear();
    service.list.mockReset();
    service.save.mockReset();
  });
  afterEach(() => vi.restoreAllMocks());

  it('local views are read as stored — an old value is not rewritten in storage', () => {
    // An older backend still knows `needs_info`; rewriting the copy on read dropped its filter for
    // good. The rewrite happens when the view is APPLIED, for the backend that answers (viewPatch).
    const views = [
      { name: 'Info', filters: { aiState: 'needs_info', lifecycle: 'needs_us' } },
      { name: 'Rules', filters: { aiState: 'rule_reply_ready,lead' } },
    ];
    localStorage.setItem(KEY, JSON.stringify(views));
    const write = vi.spyOn(Storage.prototype, 'setItem');
    expect(readLocalSavedViews()).toEqual(views);
    expect(write).not.toHaveBeenCalled();
  });

  it('applied on a backend that serves the signals, an old view writes the served values', () => {
    const view = { name: 'Rules', filters: { aiState: 'rule_reply_ready,lead' } };
    expect(viewPatch(view, true)).toEqual({ aiState: 'suggestion,lead', madeBy: 'keyword_rule' });
  });

  it('applied on an older backend, an old view keeps the value that backend knows', () => {
    const view = {
      name: 'Info',
      filters: { aiState: 'needs_info', lifecycle: 'needs_us' as const },
    };
    expect(viewPatch(view, false)).toEqual({ aiState: 'needs_info', lifecycle: 'needs_us' });
  });

  it('a server view the deploy pass has not reached yet applies as the served values', async () => {
    service.list.mockResolvedValue([
      {
        id: 1,
        name: 'Review',
        filters: { aiState: 'needs_review' },
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
      },
    ]);
    const loaded = await loadSavedViews();
    expect(viewPatch(loaded.views[0], true)).toEqual({ aiState: 'review' });
  });
});
