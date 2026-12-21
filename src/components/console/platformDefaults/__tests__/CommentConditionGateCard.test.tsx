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
  promptVersion: 'v-now',
  ...extra,
});
const base = (runs: unknown[]) => ({
  trusted: [],
  runs,
  platformModel: { provider: 'openai', model: 'gpt-4o-mini' },
  fixtureSize: 2384,
  heldoutSize: 403,
  promptVersion: 'v-now',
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
  screen.findByRole('button', { name: 'Run test (≈2,787 calls on the platform AI)' });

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
        {
          provider: 'openai',
          model: 'gpt-4o-mini',
          by: 7,
          at: '2026-12-08T10:00:00.000Z',
          promptVersion: 'v-now',
        },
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

  describe('decision counts since trust', () => {
    const trustedEntry = (model: string, extra: Record<string, unknown> = {}) => ({
      provider: 'openai',
      model,
      by: 7,
      at: '2026-12-08T10:00:00.000Z',
      promptVersion: 'v-now',
      ...extra,
    });

    it('shows each trusted entry its own counts, with thousands separators', async () => {
      state = {
        ...base([]),
        trusted: [
          trustedEntry('model-a', {
            decisions: {
              judged: 12345,
              condition: 4321,
              noCondition: 7900,
              noAnswer: 124,
              refused: 1500,
            },
          }),
          trustedEntry('model-b', {
            decisions: { judged: 3, condition: 1, noCondition: 2, noAnswer: 0, refused: 0 },
          }),
        ],
      };
      show();
      await button();
      const items = screen.getAllByRole('listitem');
      expect(items[0]).toHaveTextContent(
        'Since trust: 12,345 judge calls · condition found in 4,321 · no answer 124 · not sent (AI budget or claim error) 1,500'
      );
      expect(items[1]).toHaveTextContent(
        'Since trust: 3 judge calls · condition found in 1 · no answer 0'
      );
      // refused 0: no "not sent" part.
      expect(items[1]).not.toHaveTextContent('not sent');
    });

    it('shows no count line when the field is absent', async () => {
      state = { ...base([]), trusted: [trustedEntry('model-a')] };
      show();
      await button();
      expect(screen.getByRole('listitem')).toHaveTextContent('model-a');
      expect(screen.queryByText(/Since trust/)).not.toBeInTheDocument();
    });
  });

  it('applies the PUT result to the card without a refetch', async () => {
    state = base([run('passed', { caught: 0.99, wronglyCut: 0.03 })]);
    putResult = {
      ...state,
      trusted: [
        {
          provider: 'openai',
          model: 'gpt-4o-mini',
          by: 7,
          at: '2026-12-09T11:00:00.000Z',
          promptVersion: 'v-now',
        },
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
    it('renders the same id twice without a React key warning', async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      try {
        const item = { id: 'c-9', lang: 'en', comment: 'Twice' };
        state = base([
          run('failed', {
            wrong: { ...wrong, missed: { count: 2, items: [item, item] } },
          }),
        ]);
        show();
        await button();
        expect(screen.getAllByText('Twice')).toHaveLength(2);
        const keyWarnings = error.mock.calls.filter((args) =>
          args.some((arg) => String(arg).includes('same key'))
        );
        expect(keyWarnings).toHaveLength(0);
      } finally {
        error.mockRestore();
      }
    });
    it('lets a long unbroken comment wrap inside the card', async () => {
      const long = 'x'.repeat(300);
      state = base([
        run('failed', {
          wrong: {
            ...wrong,
            missed: { count: 1, items: [{ id: 'c-7', lang: 'en', comment: long }] },
          },
        }),
      ]);
      show();
      await button();
      // jsdom has no layout: the wrapping rule is the class that sets overflow-wrap:anywhere.
      expect(screen.getByText(long)).toHaveClass('[overflow-wrap:anywhere]');
    });
    it('shows how long a finished run took, and a dash while it runs', async () => {
      state = base([
        run('passed', { finishedAt: '2026-12-09T10:04:01.000Z' }),
        run('running', { model: 'other-model', startedAt: '2026-12-09T11:00:00.000Z' }),
      ]);
      show();
      await screen.findByText('Duration');
      expect(screen.getByText('4 min 1 s')).toBeInTheDocument();
      const runningRow = screen.getByText('openai / other-model').closest('tr');
      expect(runningRow?.querySelectorAll('td')[9]).toHaveTextContent('-');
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

  describe('held-out set and prompt version (PR 3)', () => {
    const heldoutWrong = {
      missed: { count: 0, items: [] },
      wronglyCut: { count: 2, items: [{ id: 'h-24', lang: 'no', comment: 'Flyttet til onsdag' }] },
      unreadable: { count: 0, items: [] },
    };
    const heldout = {
      status: 'passed',
      total: 403,
      caught: 1,
      wronglyCut: 0.109,
      errors: 0,
      wrong: heldoutWrong,
    };
    it('states both bars with the sizes of the two sets', async () => {
      state = base([]);
      show();
      await button();
      expect(
        screen.getByText(
          /2,384 test comments: caught ≥ 97 %, cut ≤ 8 % · 403 new comments: caught ≥ 97 %, cut ≤ 12 %/
        )
      ).toBeInTheDocument();
    });
    it('shows the held-out caught and cut columns', async () => {
      state = base([run('passed', { caught: 0.99, wronglyCut: 0.03, heldout })]);
      show();
      await button();
      expect(screen.getByRole('columnheader', { name: 'Held-out caught' })).toBeInTheDocument();
      expect(screen.getByRole('columnheader', { name: 'Held-out cut' })).toBeInTheDocument();
      expect(screen.getByText('100.0 %')).toBeInTheDocument();
      expect(screen.getByText('10.9 %')).toBeInTheDocument();
    });
    it('marks a run of an older prompt and disables its switch', async () => {
      state = base([run('passed', { caught: 0.99, wronglyCut: 0.03, promptVersion: 'v-old' })]);
      show();
      await button();
      expect(screen.getByText('older prompt')).toBeInTheDocument();
      const toggle = screen.getByRole('switch', { name: 'Trust gpt-4o-mini' });
      expect(toggle).toHaveAttribute('aria-disabled', 'true');
      fireEvent.click(toggle);
      expect(calls.filter((call) => call.method === 'put')).toEqual([]);
    });
    it('CONTROL: a run of the current prompt is not marked and its switch works', async () => {
      state = base([run('passed', { caught: 0.99, wronglyCut: 0.03 })]);
      show();
      await button();
      expect(screen.queryByText('older prompt')).not.toBeInTheDocument();
      expect(screen.getByRole('switch', { name: 'Trust gpt-4o-mini' })).not.toHaveAttribute(
        'aria-disabled',
        'true'
      );
    });
    it('a trusted entry of an older prompt says it is not in use, and can be switched off', async () => {
      state = {
        ...base([]),
        trusted: [
          {
            provider: 'openai',
            model: 'gpt-4o-mini',
            by: 7,
            at: '2026-12-08T10:00:00.000Z',
            promptVersion: 'v-old',
          },
        ],
      };
      show();
      await button();
      expect(screen.getByText(/older prompt, not in use/)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Switch off gpt-4o-mini' })).toBeInTheDocument();
    });
    it('lists the held-out wrong answers like the fixture ones', async () => {
      state = base([run('failed', { caught: 0.99, wronglyCut: 0.03, heldout })]);
      show();
      await button();
      const details = screen.getByText('Held-out wrong answers (2)').closest('details');
      expect(details).not.toHaveAttribute('open');
      expect(screen.getByText('Cut without a condition: 1 of 2 shown')).toBeInTheDocument();
      expect(screen.getByText('h-24')).toBeInTheDocument();
      expect(screen.getByText('Flyttet til onsdag')).toBeInTheDocument();
    });
    it('tolerates a backend without the held-out fields (version skew)', async () => {
      state = {
        trusted: [],
        runs: [run('passed', { caught: 0.99, wronglyCut: 0.03, promptVersion: undefined })],
        platformModel: { provider: 'openai', model: 'gpt-4o-mini' },
        fixtureSize: 2384,
      };
      show();
      expect(
        await screen.findByRole('button', { name: 'Run test (≈2,384 calls on the platform AI)' })
      ).toBeInTheDocument();
      expect(screen.queryByText('older prompt')).not.toBeInTheDocument();
    });
  });

  describe('which run offers the switch (as the server decides)', () => {
    it('a stale newest run does not hide the switch of an older passing run', async () => {
      state = base([
        run('stale', { startedAt: '2026-12-09T12:00:00.000Z' }),
        run('passed', { caught: 0.99, wronglyCut: 0.03 }),
      ]);
      show();
      await button();
      const toggle = screen.getByRole('switch', { name: 'Trust gpt-4o-mini' });
      expect(toggle).not.toHaveAttribute('aria-disabled', 'true');
    });
    it('CONTROL: a newer finished failed run still withholds the switch', async () => {
      state = base([
        run('failed', { startedAt: '2026-12-09T12:00:00.000Z', caught: 0.5, wronglyCut: 0.2 }),
        run('passed', { caught: 0.99, wronglyCut: 0.03 }),
      ]);
      show();
      await button();
      expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    });
    it('a newer run of an older prompt does not hide the switch of a current passing run', async () => {
      state = base([
        run('passed', { startedAt: '2026-12-09T12:00:00.000Z', promptVersion: 'v-old' }),
        run('passed', { caught: 0.99, wronglyCut: 0.03 }),
      ]);
      show();
      await button();
      const enabled = screen
        .getAllByRole('switch', { name: 'Trust gpt-4o-mini' })
        .filter((toggle) => toggle.getAttribute('aria-disabled') !== 'true');
      expect(enabled).toHaveLength(1);
    });
  });
  describe('a trusted entry the gate no longer uses (inUse from the backend)', () => {
    const entry = (extra: Record<string, unknown> = {}) => ({
      provider: 'openai',
      model: 'gpt-4o-mini',
      by: 7,
      at: '2026-12-08T10:00:00.000Z',
      promptVersion: 'v-now',
      ...extra,
    });
    const withEntry = (extra: Record<string, unknown> = {}) => ({
      ...base([run('passed', { caught: 0.99, wronglyCut: 0.03 })]),
      trusted: [entry(extra)],
    });
    it('an entry with inUse false says "Not in use" on the list, never "Trusted"; the run says "Not trusted"', async () => {
      state = withEntry({ inUse: false, notInUseReason: 'no_recorded_effort' });
      show();
      await button();
      const toggle = screen.getByRole('switch', { name: 'Trust gpt-4o-mini' });
      expect(toggle).toHaveAttribute('aria-checked', 'false');
      expect(screen.queryByText('Trusted')).not.toBeInTheDocument();
      // The reason is on the list entry only: the run row may well be a fresh passed run that
      // switching on would trust (review 2 LOW-A).
      expect(screen.getAllByText(/Not in use — run the test again/)).toHaveLength(1);
      expect(screen.getByText('Not trusted')).toBeInTheDocument();
      // It is still stored, so it can still be switched off.
      expect(screen.getByRole('button', { name: 'Switch off gpt-4o-mini' })).toBeInTheDocument();
    });
    it('CONTROL: an entry without inUse (an older backend) still reads as trusted', async () => {
      state = withEntry();
      show();
      await button();
      expect(screen.getByRole('switch', { name: 'Trust gpt-4o-mini' })).toHaveAttribute(
        'aria-checked',
        'true'
      );
      expect(screen.getByText('Trusted')).toBeInTheDocument();
      expect(screen.queryByText(/Not in use/)).not.toBeInTheDocument();
    });
    it('CONTROL: an entry with inUse true reads as trusted', async () => {
      state = withEntry({ inUse: true });
      show();
      await button();
      expect(screen.getByText('Trusted')).toBeInTheDocument();
      expect(screen.queryByText(/Not in use/)).not.toBeInTheDocument();
    });
    it.each([
      ['no_recorded_effort', 'trusted before effort was recorded'],
      ['effort_changed', 'the reasoning effort changed since the test'],
      ['old_prompt', 'the prompt changed since the test'],
    ])('names the reason %s in plain words', async (reason, words) => {
      state = withEntry({ inUse: false, notInUseReason: reason });
      show();
      await button();
      expect(
        screen.getByText(new RegExp(`Not in use — run the test again \\(${words}\\)`))
      ).toBeInTheDocument();
    });
    // Review 2 LOW-A: the stored entry is not in use, but the row is a fresh passed run on the
    // current prompt (old_prompt: a new prompt was tested; effort_changed: the newest run was at
    // today's effort). Switching it on would trust it, so the row must not say "run the test again".
    it.each(['old_prompt', 'effort_changed'])(
      'a fresh passed run beside a %s entry: the run says "Not trusted" and can be switched on',
      async (reason) => {
        state = withEntry({
          inUse: false,
          notInUseReason: reason,
          ...(reason === 'old_prompt' ? { promptVersion: 'v-old' } : {}),
        });
        show();
        await button();
        const toggle = screen.getByRole('switch', { name: 'Trust gpt-4o-mini' });
        expect(toggle).toHaveAttribute('aria-checked', 'false');
        expect(toggle).not.toBeInactive();
        expect(screen.getByText('Not trusted')).toBeInTheDocument();
        // The reason stays, on the trusted list entry only.
        expect(screen.getAllByText(/Not in use — run the test again \(/)).toHaveLength(1);
      }
    );
    // Review 3 NIT: a failed read is not fixed by a new test run, so the entry does not ask for one.
    it('read_failed: says the state could not be read, to reload or try later; no new run asked', async () => {
      state = withEntry({ inUse: false, notInUseReason: 'read_failed' });
      show();
      await button();
      expect(
        screen.getByText(
          / - Not in use: the state could not be read\. Reload the page or try later\.$/
        )
      ).toBeInTheDocument();
      expect(screen.queryByText(/run the test again/)).not.toBeInTheDocument();
      expect(screen.getByText('Not trusted')).toBeInTheDocument();
    });
    it('an unknown or absent reason still says "Not in use", with no reason', async () => {
      state = withEntry({ inUse: false, notInUseReason: 'something_new' });
      show();
      await button();
      // The list entry, without a reason.
      expect(screen.getAllByText(/Not in use — run the test again$/)).toHaveLength(1);
      expect(screen.queryByText(/\(something_new\)|undefined/)).not.toBeInTheDocument();
    });
  });
});
