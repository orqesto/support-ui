/** The team and category pick check: its own kind, routes, and the extra team-accuracy share. */
import { vi, describe, it, expect, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const calls: { method: string; url: string }[] = [];
let state: Record<string, unknown> = {};
vi.mock('@/lib/api-client', () => ({
  apiClient: {
    get: (url: string) => {
      calls.push({ method: 'get', url });
      return Promise.resolve({ data: { success: true, data: state } });
    },
    post: (url: string) => {
      calls.push({ method: 'post', url });
      return Promise.resolve({ data: { success: true } });
    },
    put: () => Promise.resolve({ data: { data: state } }),
  },
}));
vi.mock('sonner', () => ({ toast: { error: () => undefined, success: () => undefined } }));

const { CommentConditionGateCard } = await import('../CommentConditionGateCard');
const none = { count: 0, items: [] };

afterEach(() => cleanup());

describe('CommentConditionGateCard kind="team_category_pick"', () => {
  it('runs on its own route and shows the team accuracy a run carries', async () => {
    state = {
      trusted: [],
      runs: [
        {
          provider: 'openai',
          model: 'model-x',
          status: 'passed',
          startedAt: '2026-12-17T10:00:00.000Z',
          caught: 0.97,
          wronglyCut: 0.01,
          teamAccuracy: 0.985,
          wrong: { missed: none, wronglyCut: none, unreadable: none },
        },
      ],
      platformModel: { provider: 'openai', model: 'model-x' },
      fixtureSize: 60,
      heldoutSize: 0,
      promptVersion: 'tcp2',
    };
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <CommentConditionGateCard
          kind="team_category_pick"
          title="Team and category pick check"
          description="desc"
        />
      </QueryClientProvider>
    );
    expect(screen.getByText('Team and category pick check')).toBeInTheDocument();
    expect(await screen.findByText(/98\.5 %/)).toBeInTheDocument();
    expect(screen.getByText(/Team right/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Run test/ }));
    await waitFor(() =>
      expect(calls).toContainEqual({
        method: 'post',
        url: '/api/admin/platform/model-gates/team_category_pick/runs',
      })
    );
  });
});
