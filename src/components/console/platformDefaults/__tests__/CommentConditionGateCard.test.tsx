/**
 * Platform Defaults -> Comment condition check: the test-run button, the per-run rows and the
 * trust switch (offered only for a model whose newest run passed).
 */
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const calls: { method: string; url: string; body?: unknown }[] = [];
let state: Record<string, unknown> = {};
let putError: Error | null = null;
vi.mock('@/lib/api-client', () => ({
  apiClient: {
    get: () => Promise.resolve({ data: { success: true, data: state } }),
    post: (url: string, body: unknown) => {
      calls.push({ method: 'post', url, body });
      return Promise.resolve({ data: { success: true } });
    },
    put: (url: string, body: unknown) => {
      calls.push({ method: 'put', url, body });
      return putError ? Promise.reject(putError) : Promise.resolve({ data: { data: state } });
    },
  },
}));
// The real toast wrapper and error formatter run; only the toast library is observed.
const shown = vi.fn();
vi.mock('sonner', () => ({
  toast: { error: (message: string) => void shown(message), success: () => undefined },
}));

const { CommentConditionGateCard } = await import('../CommentConditionGateCard');

const run = (status: string, extra: Record<string, unknown> = {}) => ({
  provider: 'openai',
  model: 'gpt-4o-mini',
  status,
  startedAt: '2026-12-09T10:00:00.000Z',
  ...extra,
});
const base = (runs: unknown[]) => ({
  trusted: [],
  runs,
  platformModel: { provider: 'openai', model: 'gpt-4o-mini' },
  fixtureSize: 120,
});
const show = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <CommentConditionGateCard />
    </QueryClientProvider>
  );
const button = async () =>
  screen.findByRole('button', { name: 'Run test (≈120 calls on the platform AI)' });

beforeEach(() => {
  calls.length = 0;
  putError = null;
  shown.mockClear();
});
afterEach(() => cleanup());

describe('CommentConditionGateCard', () => {
  it('disables the button while a run is running', async () => {
    state = base([run('running')]);
    show();
    expect(await button()).toHaveAttribute('aria-disabled', 'true');
  });

  it('shows a stale run as stale with the button enabled', async () => {
    state = base([run('stale')]);
    show();
    expect(await button()).not.toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText('stale')).toBeInTheDocument();
  });

  it('starts a run with a POST', async () => {
    state = base([]);
    show();
    fireEvent.click(await button());
    await waitFor(() =>
      expect(calls).toContainEqual({
        method: 'post',
        url: '/api/admin/platform/comment-condition-gate/runs',
        body: {},
      })
    );
  });

  it('offers no switch for a failed run', async () => {
    state = base([run('failed', { caught: 0.5, wronglyCut: 0.2 })]);
    show();
    await button();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(screen.getByText('50.0 %')).toBeInTheDocument();
  });

  it('offers the switch for a passed run and sends the PUT', async () => {
    state = base([run('passed', { caught: 0.99, wronglyCut: 0.03 })]);
    show();
    await button();
    fireEvent.click(screen.getByRole('switch', { name: 'Trust gpt-4o-mini' }));
    await waitFor(() =>
      expect(calls).toContainEqual({
        method: 'put',
        url: '/api/admin/platform/comment-condition-gate/trust',
        body: { provider: 'openai', model: 'gpt-4o-mini', trusted: true },
      })
    );
  });

  // What the app's api-client interceptor throws for a 4xx that carried a body.
  const serverRefusal = (status: number, body: Record<string, unknown>) =>
    Object.assign(new Error(String(body.error)), { status, data: body });

  it('shows the server error text when the switch is refused with a 409', async () => {
    state = base([run('passed', { caught: 0.99, wronglyCut: 0.03 })]);
    putError = serverRefusal(409, {
      success: false,
      error: 'The newest test run of this model did not pass.',
      reason: 'run_not_passed',
    });
    show();
    await button();
    fireEvent.click(screen.getByRole('switch', { name: 'Trust gpt-4o-mini' }));
    await waitFor(() => expect(shown).toHaveBeenCalled());
    expect(shown.mock.calls[0][0]).toContain('The newest test run of this model did not pass.');
  });

  it('lets an admin switch off a trusted model whose newest run failed', async () => {
    state = {
      ...base([run('failed', { caught: 0.5, wronglyCut: 0.2 })]),
      trusted: [
        { provider: 'openai', model: 'gpt-4o-mini', by: 7, at: '2026-12-08T10:00:00.000Z' },
      ],
    };
    show();
    await button();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Switch off gpt-4o-mini' }));
    await waitFor(() =>
      expect(calls).toContainEqual({
        method: 'put',
        url: '/api/admin/platform/comment-condition-gate/trust',
        body: { provider: 'openai', model: 'gpt-4o-mini', trusted: false },
      })
    );
  });
});
