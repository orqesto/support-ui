/**
 * Platform Defaults -> the note-split check: the same gate card on its own kind. Own routes, own
 * run, the three note-split metrics in plain words, and the say parts cut as a list of their own.
 */
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const calls: { method: string; url: string; body?: unknown }[] = [];
let state: Record<string, unknown> = {};
vi.mock('@/lib/api-client', () => ({
  apiClient: {
    get: (url: string) => {
      calls.push({ method: 'get', url });
      return Promise.resolve({ data: { success: true, data: state } });
    },
    post: (url: string, body: unknown) => {
      calls.push({ method: 'post', url, body });
      return Promise.resolve({ data: { success: true } });
    },
    put: (url: string, body: unknown) => {
      calls.push({ method: 'put', url, body });
      return Promise.resolve({ data: { data: state } });
    },
  },
}));
vi.mock('sonner', () => ({ toast: { error: () => undefined, success: () => undefined } }));

const { CommentConditionGateCard } = await import('../CommentConditionGateCard');

const items = (id: string) => ({
  count: 1,
  items: [{ id, lang: 'en', comment: `note ${id}` }],
});
const none = { count: 0, items: [] };
const run = (extra: Record<string, unknown> = {}) => ({
  provider: 'openai',
  model: 'gpt-4o-mini',
  status: 'passed',
  startedAt: '2026-12-10T10:00:00.000Z',
  promptVersion: 'ns1-abc',
  caught: 0.97,
  wronglyCut: 0,
  sayKept: 0.96,
  heldout: { status: 'passed', caught: 0.95, wronglyCut: 0, sayKept: 0.98 },
  wrong: { missed: none, wronglyCut: items('fact-1'), unreadable: none, sayCut: items('say-1') },
  ...extra,
});
const base = (runs: unknown[]) => ({
  trusted: [],
  runs,
  platformModel: { provider: 'openai', model: 'gpt-4o-mini' },
  fixtureSize: 100,
  heldoutSize: 50,
  promptVersion: 'ns1-abc',
});
const show = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <CommentConditionGateCard
        kind="note_split"
        title="Guided note split check"
        description="Until a model is trusted (it passes this test and an admin switches it on), the note check only warns."
      />
    </QueryClientProvider>
  );

beforeEach(() => {
  calls.length = 0;
});
afterEach(() => cleanup());

describe('CommentConditionGateCard kind="note_split"', () => {
  it('reads and runs through its own routes, with its own title and description', async () => {
    state = base([]);
    show();
    fireEvent.click(await screen.findByRole('button', { name: /Run test/ }));
    await waitFor(() =>
      expect(calls).toContainEqual({
        method: 'post',
        url: '/api/admin/platform/model-gates/note_split/runs',
        body: {},
      })
    );
    expect(calls).toContainEqual({
      method: 'get',
      url: '/api/admin/platform/model-gates/note_split',
    });
    expect(screen.getByText('Guided note split check')).toBeInTheDocument();
    expect(screen.getByText(/only warns/)).toBeInTheDocument();
  });

  it('trusts through the kind trust route', async () => {
    state = base([run()]);
    show();
    fireEvent.click(await screen.findByRole('switch', { name: 'Trust gpt-4o-mini' }));
    await waitFor(() =>
      expect(calls).toContainEqual({
        method: 'put',
        url: '/api/admin/platform/model-gates/note_split/trust',
        body: { provider: 'openai', model: 'gpt-4o-mini', trusted: true },
      })
    );
  });

  it('labels the three metrics in plain words, with the bar', async () => {
    state = base([run()]);
    show();
    await screen.findByRole('button', { name: /Run test/ });
    for (const label of ['Coaching caught', 'Facts wrongly dropped', 'Say parts kept']) {
      expect(screen.getByRole('columnheader', { name: label })).toBeInTheDocument();
    }
    expect(screen.queryByRole('columnheader', { name: 'Wrongly cut' })).not.toBeInTheDocument();
    expect(screen.getByText(/0 facts dropped/)).toBeInTheDocument();
    expect(screen.getByText('96.0 %')).toBeInTheDocument();
  });

  it('shows the say parts cut as a list apart from the facts wrongly dropped', async () => {
    state = base([run()]);
    show();
    await screen.findByRole('button', { name: /Run test/ });
    const details = screen.getByText('Wrong answers (2)').closest('details') as HTMLElement;
    const dropped = within(details).getByText('Facts wrongly dropped: 1')
      .parentElement as HTMLElement;
    const cut = within(details).getByText('Say parts cut: 1').parentElement as HTMLElement;
    expect(dropped).not.toBe(cut);
    expect(within(dropped).getByText('fact-1')).toBeInTheDocument();
    expect(within(dropped).queryByText('say-1')).not.toBeInTheDocument();
    expect(within(cut).getByText('say-1')).toBeInTheDocument();
  });
});
