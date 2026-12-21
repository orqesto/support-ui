/**
 * A person's view may carry a built-in's name ("SLA breached"). The pills and their counts were
 * keyed by the name, so the two pills shared one React key and one count: React kept one pill
 * and both read the same number. They are keyed by `viewKey` now.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import type { FilterState } from '@/features/messages/stores/messagesStore';
import type { ThreadCountRequest } from '@/features/messages/hooks/useThreadViewCounts';
import { SLA_LABELS } from '@/lib/threadStateLabels';
import { BUILT_IN_VIEWS, viewKey } from '../savedViews';

const service = vi.hoisted(() => ({
  list: vi.fn(),
  save: vi.fn(),
  remove: vi.fn(),
  rename: vi.fn(),
}));
vi.mock('@/features/messages/services/savedView.service', () => ({ savedViewService: service }));
vi.mock('../useFilterOptions', () => ({
  useFilterOptions: () => ({
    assignees: [{ value: 'me', label: 'Me' }],
    departments: [],
    sources: [],
    labels: [],
    aliases: [],
  }),
}));
vi.mock('@/features/messages/hooks/useLeadsHidden', () => ({ useLeadsHidden: () => false }));
vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({ theme: 'light' }) }));

// Each count request answers a number of its own, read by the request's key.
const asked = vi.hoisted(() => ({ keys: [] as string[] }));
const COUNT_BY_KEY: Record<string, number> = { [`builtin:${'SLA breached'}`]: 4, 'id:7': 9 };
vi.mock('@/features/messages/hooks/useThreadViewCounts', () => ({
  useThreadViewCounts: (requests: ThreadCountRequest[]) => {
    asked.keys = requests.map((request) => request.key);
    return Object.fromEntries(requests.map((request) => [request.key, COUNT_BY_KEY[request.key]]));
  },
}));

const { MessageFilterBar } = await import('../MessageFilterBar');

beforeEach(() => {
  localStorage.clear();
  asked.keys = [];
  service.list
    .mockReset()
    .mockResolvedValue([
      { id: 7, name: SLA_LABELS.breached, filters: { assigneeId: 'me', slaBreached: true } },
    ]);
});
afterEach(cleanup);

const renderBar = () =>
  render(
    <MessageFilterBar
      filters={{} as FilterState}
      pagination={{ page: 1, limit: 20, total: 17 }}
      activeFilterCount={0}
      onFilterChange={vi.fn()}
      onFilterPatch={vi.fn()}
      onCommitSearch={vi.fn()}
      onClearFilters={vi.fn()}
      isKanban={false}
      countViews={{ refreshKey: 0 }}
    />
  );

const pillsNamed = (name: string) =>
  screen
    .queryAllByRole('button', { pressed: false })
    .filter((button) => button.textContent?.startsWith(name));

describe('a view named like a built-in', () => {
  it('the built-in is still called SLA breached (the clash this test is about)', () => {
    expect(BUILT_IN_VIEWS.some((view) => view.name === SLA_LABELS.breached)).toBe(true);
    expect(SLA_LABELS.breached).toBe('SLA breached');
  });

  it('shows both pills, each with its own count', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    renderBar();
    await waitFor(() => expect(pillsNamed(SLA_LABELS.breached)).toHaveLength(2));
    const counts = pillsNamed(SLA_LABELS.breached).map((pill) =>
      pill.textContent?.slice(SLA_LABELS.breached.length).trim()
    );
    expect(counts.sort()).toEqual(['4', '9']);
    // No duplicate-key warning from React.
    expect(errors.mock.calls.flat().join(' ')).not.toMatch(/same key/);
    errors.mockRestore();
  });

  it('asks one count per pill, under keys that never repeat', async () => {
    renderBar();
    await waitFor(() => expect(asked.keys).toContain('id:7'));
    expect(new Set(asked.keys).size).toBe(asked.keys.length);
  });
});

describe('viewKey', () => {
  it('built-in, saved and device-only views never share a key', () => {
    const name = SLA_LABELS.breached;
    const keys = [
      viewKey({ name, filters: {}, builtIn: true }),
      viewKey({ name, filters: {}, id: 7 }),
      viewKey({ name, filters: {} }),
    ];
    expect(new Set(keys).size).toBe(3);
  });
});
