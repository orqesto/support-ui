/**
 * The filter bar against the workspace's signals, before and after they are read.
 *
 * - A saved view naming several AI States, applied before the answer lands, waits for it (the
 *   shared read, at most FILTER_SIGNALS_WAIT_MS): an older backend (`null`, or `signals` without
 *   `lead`) gets one value, one that serves the signals (or a failed read: every signal on) them all.
 * - The view counts wait for it too, so a view's count is asked once, for the right list.
 * - Once the answer is in, filters set before it are made to fit it (reconcileSignalFilters);
 *   never while it is only a stand-in.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import type { FilterState } from '@/features/messages/stores/messagesStore';
import type { FilterSignals } from '../../aiStateOptions';

const ALL_ON: FilterSignals = {
  keywordReply: true,
  kbOutcome: true,
  mergedThreads: true,
  alsoMatched: true,
  lead: true,
};

const service = vi.hoisted(() => ({
  list: vi.fn(),
  save: vi.fn(),
  remove: vi.fn(),
  rename: vi.fn(),
}));
vi.mock('@/features/messages/services/savedView.service', () => ({ savedViewService: service }));

const options = vi.hoisted(() => ({
  signals: null as unknown,
  signalsState: 'known' as 'loading' | 'waited' | 'known',
}));
vi.mock('../useFilterOptions', () => ({
  useFilterOptions: () => ({
    assignees: [],
    departments: [],
    sources: [],
    labels: [],
    aliases: [],
    signals: options.signals,
    signalsState: options.signalsState,
  }),
}));

const getFilterSignals = vi.hoisted(() => vi.fn<() => Promise<unknown>>());
vi.mock('@/services/message.service', () => ({
  messageService: { getFilterSignals: () => getFilterSignals() },
}));

const counts = vi.hoisted(() => ({ enabled: [] as boolean[] }));
vi.mock('@/features/messages/hooks/useThreadViewCounts', () => ({
  useThreadViewCounts: (_requests: unknown, _key: unknown, enabled: boolean) => {
    counts.enabled.push(enabled);
    return {};
  },
}));
// Not under test, and its real read would go to the network.
vi.mock('../useRecentSearches', () => ({
  useRecentSearches: () => ({ recent: [], record: vi.fn(), remove: vi.fn(), clear: vi.fn() }),
}));
vi.mock('@/features/messages/hooks/useLeadsHidden', () => ({ useLeadsHidden: () => false }));
vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({ theme: 'light' }) }));

const { MessageFilterBar } = await import('../MessageFilterBar');
const { reconcileSignalFilters } = await import('../reconcileSignalFilters');

const SEVERAL = {
  id: 1,
  name: 'Waiting on us',
  filters: { aiState: 'suggestion,lead' },
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
};

beforeEach(() => {
  localStorage.clear();
  service.list.mockReset().mockResolvedValue([SEVERAL]);
  getFilterSignals.mockReset();
  options.signals = null;
  options.signalsState = 'known';
  counts.enabled = [];
});
afterEach(cleanup);

const setup = (filters: FilterState = {} as FilterState, countViews = false) => {
  const onFilterPatch = vi.fn();
  render(
    <MessageFilterBar
      filters={filters}
      pagination={{ page: 1, limit: 20, total: 17 }}
      activeFilterCount={0}
      onFilterChange={vi.fn()}
      onFilterPatch={onFilterPatch}
      onCommitSearch={vi.fn()}
      onClearFilters={vi.fn()}
      countViews={countViews ? { refreshKey: 0 } : undefined}
    />
  );
  return { onFilterPatch };
};

describe('a saved view applied before the signals are read', () => {
  it('older backend (null): the view keeps the first value it knows', async () => {
    options.signals = ALL_ON; // the stand-in while loading
    options.signalsState = 'loading';
    getFilterSignals.mockResolvedValue(null);
    const { onFilterPatch } = setup();
    fireEvent.click(await screen.findByText('Waiting on us'));
    await waitFor(() => expect(onFilterPatch).toHaveBeenCalledWith({ aiState: 'lead' }));
    expect(getFilterSignals).toHaveBeenCalledTimes(1);
  });

  it('newer backend, or a failed read (every signal on): the view keeps every value', async () => {
    options.signals = ALL_ON;
    options.signalsState = 'loading';
    getFilterSignals.mockResolvedValue(ALL_ON);
    const { onFilterPatch } = setup();
    fireEvent.click(await screen.findByText('Waiting on us'));
    await waitFor(() => expect(onFilterPatch).toHaveBeenCalledWith({ aiState: 'suggestion,lead' }));
  });

  it('CONTROL: once known, the view applies at once, with no read', async () => {
    options.signals = null;
    const { onFilterPatch } = setup();
    fireEvent.click(await screen.findByText('Waiting on us'));
    expect(onFilterPatch).toHaveBeenCalledWith({ aiState: 'lead' });
    expect(getFilterSignals).not.toHaveBeenCalled();
  });
});

describe('the view counts wait for the signals', () => {
  it('held while loading, when a view names an AI State', async () => {
    options.signals = ALL_ON;
    options.signalsState = 'loading';
    setup({} as FilterState, true);
    await screen.findByText('Waiting on us');
    expect(counts.enabled.at(-1)).toBe(false);
  });

  it('asked once the answer is in, or the wait is over', async () => {
    options.signalsState = 'waited';
    options.signals = ALL_ON;
    setup({} as FilterState, true);
    await screen.findByText('Waiting on us');
    expect(counts.enabled.at(-1)).toBe(true);
  });

  it('CONTROL: not held when no view names an AI State', async () => {
    service.list.mockResolvedValue([]);
    options.signals = ALL_ON;
    options.signalsState = 'loading';
    setup({} as FilterState, true);
    await waitFor(() => expect(service.list).toHaveBeenCalled());
    expect(counts.enabled.at(-1)).toBe(true);
  });
});

describe('filters set before the answer, made to fit it', () => {
  it('older backend: one AI State, no signal filters', async () => {
    options.signals = null;
    const { onFilterPatch } = setup({
      aiState: 'suggestion,lead',
      kbOutcome: 'saved',
      hasMergedThreads: true,
    } as FilterState);
    await waitFor(() =>
      expect(onFilterPatch).toHaveBeenCalledWith({
        aiState: 'lead',
        kbOutcome: 'all',
        hasMergedThreads: false,
      })
    );
  });

  it('🔴 never while the signals are only a stand-in (loading or waited out)', async () => {
    options.signals = ALL_ON;
    options.signalsState = 'waited';
    // A stored value would be narrowed against every signal on: not yet.
    const { onFilterPatch } = setup({ aiState: 'needs_review', kbOutcome: 'saved' } as FilterState);
    await screen.findByText('Waiting on us');
    expect(onFilterPatch).not.toHaveBeenCalled();
  });
});

describe('Made by set where the workspace has no keyword replies', () => {
  it('the bar shows its token, and nothing clears it', async () => {
    options.signals = { ...ALL_ON, keywordReply: false };
    const { onFilterPatch } = setup({
      aiState: 'auto_handled',
      madeBy: 'keyword_rule',
    } as FilterState);
    expect((await screen.findAllByText(/Auto-handled · Keyword rule/)).length).toBeGreaterThan(0);
    expect(onFilterPatch).not.toHaveBeenCalledWith(expect.objectContaining({ madeBy: 'all' }));
  });

  it('CONTROL: without Made by set, the token names only the value', async () => {
    options.signals = { ...ALL_ON, keywordReply: false };
    setup({ aiState: 'auto_handled', madeBy: 'all' } as FilterState);
    expect((await screen.findAllByText(/Auto-handled/)).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Keyword rule/)).toBeNull();
  });
});

describe('reconcileSignalFilters', () => {
  const base = { aiState: 'all' } as FilterState;

  it('older backend: a CSV keeps its first known value; Needs review keeps its old name', () => {
    expect(reconcileSignalFilters({ ...base, aiState: 'suggestion,lead' }, null)).toEqual({
      aiState: 'lead',
    });
    expect(reconcileSignalFilters({ ...base, aiState: 'review,lead' }, null)).toEqual({
      aiState: 'needs_review',
    });
  });

  it('an older backend that sends signals without lead is an older backend too; Made by goes', () => {
    const { lead: _lead, ...unserved } = ALL_ON;
    expect(
      reconcileSignalFilters({ ...base, aiState: 'suggestion,lead', madeBy: 'ai' }, unserved)
    ).toEqual({ aiState: 'lead', madeBy: 'all' });
  });

  it('newer backend: a stored needs_review reads as Needs review; Made by is kept', () => {
    expect(reconcileSignalFilters({ ...base, aiState: 'needs_review' }, ALL_ON)).toEqual({
      aiState: 'review',
    });
    // An old keyword link in a workspace with no keyword replies: Made by stays, so its token
    // shows and the list is honestly empty (clearing it would list every AI reply instead).
    expect(
      reconcileSignalFilters(
        { ...base, aiState: 'suggestion', madeBy: 'keyword_rule' },
        { ...ALL_ON, keywordReply: false }
      )
    ).toBeNull();
    expect(
      reconcileSignalFilters({ ...base, aiState: 'suggestion', madeBy: 'keyword_rule' }, ALL_ON)
    ).toBeNull();
  });

  it('each signal filter goes when its signal is off', () => {
    const set = {
      ...base,
      kbOutcome: 'failed',
      hasMergedThreads: true,
      alsoMatchedTeam: true,
    } as FilterState;
    expect(
      reconcileSignalFilters(set, { ...ALL_ON, kbOutcome: false, alsoMatched: false })
    ).toEqual({ kbOutcome: 'all', alsoMatchedTeam: false });
  });

  it('CONTROL: what already fits changes nothing (every signal on keeps a CSV)', () => {
    expect(reconcileSignalFilters({ ...base, aiState: 'review,lead' }, ALL_ON)).toBeNull();
    expect(reconcileSignalFilters({ ...base, aiState: 'needs_review' }, null)).toBeNull();
    expect(reconcileSignalFilters(base, null)).toBeNull();
  });
});
