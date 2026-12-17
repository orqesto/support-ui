/** Platform Defaults -> the Cc-only draft check: the gate card on the cc_recheck kind. */
import { vi, describe, it, expect, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const calls: { method: string; url: string }[] = [];
const none = { count: 0, items: [] };
const state = {
  trusted: [],
  runs: [
    {
      provider: 'openai',
      model: 'gpt-4o-mini',
      status: 'passed',
      startedAt: '2026-12-10T10:00:00.000Z',
      promptVersion: 'cc1',
      caught: 0.97,
      wronglyCut: 0,
      heldout: { status: 'passed', caught: 0.95, wronglyCut: 0 },
      wrong: { missed: none, wronglyCut: none, unreadable: none },
    },
  ],
  platformModel: { provider: 'openai', model: 'gpt-4o-mini' },
  fixtureSize: 100,
  heldoutSize: 50,
  promptVersion: 'cc1',
};
vi.mock('@/lib/api-client', () => ({
  apiClient: {
    get: (url: string) => {
      calls.push({ method: 'get', url });
      return Promise.resolve({ data: { success: true, data: state } });
    },
    post: () => Promise.resolve({ data: { success: true } }),
    put: () => Promise.resolve({ data: { data: state } }),
  },
}));
vi.mock('sonner', () => ({ toast: { error: () => undefined, success: () => undefined } }));

const { CommentConditionGateCard } = await import('../CommentConditionGateCard');

describe('Cc-only draft check card', () => {
  afterEach(() => cleanup());
  it('reads its own route, with its own words for the columns and wrong groups', async () => {
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <CommentConditionGateCard kind="cc_recheck" title="Cc-only draft check" />
      </QueryClientProvider>
    );
    await screen.findByText('Cc-only draft check');
    await waitFor(() => expect(screen.getByText('Not-asked caught')).toBeInTheDocument());
    expect(calls[0].url).toBe('/api/admin/platform/model-gates/cc_recheck');
    expect(screen.getByText('Drafts wrongly dropped')).toBeInTheDocument();
    expect(screen.getByText('Held-out not-asked caught')).toBeInTheDocument();
    expect(screen.getByText('Held-out drafts wrongly dropped')).toBeInTheDocument();
    expect(screen.queryByText(/Say parts kept/)).not.toBeInTheDocument();
    void within;
  });
});
