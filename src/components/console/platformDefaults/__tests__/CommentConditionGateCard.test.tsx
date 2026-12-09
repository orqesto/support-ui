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
let putResult: Record<string, unknown> | null = null;
let gets = 0;
vi.mock('@/lib/api-client', () => ({
  apiClient: {
    get: () => {
      gets += 1;
      return Promise.resolve({ data: { success: true, data: state } });
    },
    post: (url: string, body: unknown) => {
      calls.push({ method: 'post', url, body });
      return Promise.resolve({ data: { success: true } });
    },
    put: (url: string, body: unknown) => {
      calls.push({ method: 'put', url, body });
      return putError
        ? Promise.reject(putError)
        : Promise.resolve({ data: { data: putResult ?? state } });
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
  putResult = null;
  gets = 0;
  shown.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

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

  it('applies the PUT result to the card without a refetch', async () => {
    state = base([run('passed', { caught: 0.99, wronglyCut: 0.03 })]);
    putResult = {
      ...state,
      trusted: [
        { provider: 'openai', model: 'gpt-4o-mini', by: 7, at: '2026-12-09T11:00:00.000Z' },
      ],
    };
    show();
    await button();
    const readsBefore = gets;
    fireEvent.click(screen.getByRole('switch', { name: 'Trust gpt-4o-mini' }));
    expect(
      await screen.findByRole('button', { name: 'Switch off gpt-4o-mini' })
    ).toBeInTheDocument();
    expect(gets).toBe(readsBefore);
  });

  describe('polling', () => {
    it('re-reads every 10 s while a run is running', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      state = base([run('running')]);
      show();
      await button();
      const readsBefore = gets;
      await vi.advanceTimersByTimeAsync(10_500);
      expect(gets).toBeGreaterThan(readsBefore);
    });
    it('does not re-read when no run is running', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      state = base([run('passed', { caught: 0.99, wronglyCut: 0.03 })]);
      show();
      await button();
      const readsBefore = gets;
      await vi.advanceTimersByTimeAsync(35_000);
      expect(gets).toBe(readsBefore);
    });
  });

  describe('wrong items of the newest run', () => {
    const wrong = {
      missed: {
        count: 3,
        items: [{ id: 'c-1', lang: 'de', comment: 'Nur wenn der Kunde zahlt' }],
      },
      wronglyCut: { count: 1, items: [{ id: 'c-2', lang: 'en', comment: 'Thanks, done' }] },
      unreadable: { count: 0, items: [] },
    };
    it('lists the three groups collapsed, with id, language, text and the capped note', async () => {
      state = base([run('failed', { caught: 0.5, wronglyCut: 0.2, wrong })]);
      show();
      await button();
      const details = screen.getByText('Wrong answers (4)').closest('details');
      expect(details).not.toHaveAttribute('open');
      expect(screen.getByText('Missed the condition: 1 of 3 shown')).toBeInTheDocument();
      expect(screen.getByText('Cut without a condition: 1')).toBeInTheDocument();
      expect(screen.getByText('No answer: 0')).toBeInTheDocument();
      expect(screen.getByText('c-1')).toBeInTheDocument();
      expect(screen.getByText('Nur wenn der Kunde zahlt')).toBeInTheDocument();
      expect(screen.getByText('c-2')).toBeInTheDocument();
    });
    it('shows nothing extra for a run stored before the lists existed', async () => {
      state = base([run('failed', { caught: 0.5, wronglyCut: 0.2 })]);
      show();
      await button();
      expect(screen.queryByText(/Wrong answers/)).not.toBeInTheDocument();
    });
    it('shows the lists of the newest run of a model only', async () => {
      state = base([
        run('failed', { startedAt: '2026-12-08T10:00:00.000Z', wrong }),
        run('failed', { startedAt: '2026-12-09T10:00:00.000Z' }),
      ]);
      show();
      await button();
      expect(screen.queryByText(/Wrong answers/)).not.toBeInTheDocument();
    });
  });
});
