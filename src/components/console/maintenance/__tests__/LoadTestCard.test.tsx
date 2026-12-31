/**
 * Console → Maintenance › Load test: the card shows what the backend says may start and why not,
 * sends exactly one request per press, and is not there on a backend without the routes.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { toast } from 'sonner';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('@/lib/api-client', () => ({ apiClient: api }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { LoadTestCard } from '../LoadTestCard';
import type { LoadTestCardState, LoadTestRefusals } from '@/services/loadTest.service';
import { chooseOption } from '@/test/chooseOption';

const ROUTE = '/api/system/maintenance/load-test';
const NONE = 'There are no test workspaces. Create them first';
const refusals = (over: Partial<LoadTestRefusals> = {}): LoadTestRefusals => ({
  createTrial: null,
  createFull: 'The full size needs a trial that passed on this backend version',
  continue: 'There is no unfinished creation to continue',
  remove: 'There is nothing to remove',
  removeAnyway: 'No removal is waiting for queued work',
  mockStart: 'The mock AI is already running',
  mockStop: null,
  documentCheck: NONE,
  live: NONE,
  liveAnyway: NONE,
  import: NONE,
  importAnyway: NONE,
  sampler: NONE,
  sessions: NONE,
  sessionsRevoke: NONE,
  ...over,
});
const run = {
  status: 'running' as const,
  startedAt: '2026-12-30T10:00:00.000Z',
  endedAt: null,
  error: null,
  log: [],
};
type Over = Partial<Omit<LoadTestCardState, 'state'>> & {
  state?: Partial<LoadTestCardState['state']>;
};
const card = ({ state, ...over }: Over = {}): LoadTestCardState => ({
  refusal: null,
  owner: { split: false, cores: 2, memoryMb: 700, memoryLimitMb: 1536 },
  workspaces: [],
  queue: { jobs: 0, more: false },
  mockAnswers: true,
  refusals: refusals(),
  results: [],
  sessionsFile: false,
  ...over,
  state: {
    data: null,
    job: null,
    mock: { status: 'running', error: null },
    documentCheck: null,
    tools: { live: null, import: null, sampler: null },
    sessions: { status: 'none', agents: 0, expiresAt: null, error: null },
    ...state,
  },
});
const workspaces = [
  { id: 1, slug: 'lt-l-11' },
  { id: 2, slug: 'lt-l-12' },
];
const complete = (over: Over = {}) =>
  card({
    workspaces,
    refusals: refusals({
      createTrial: 'Test workspaces exist. Remove them first',
      remove: null,
      documentCheck: null,
      live: 'The document check has not ended. Wait for it, or start anyway',
      liveAnyway: null,
      import: null,
      importAnyway: null,
      sampler: null,
      sessions: null,
      sessionsRevoke: null,
    }),
    ...over,
    state: { data: { scale: 'trial', phase: 'complete' }, ...over.state },
  });

const show = (answer: unknown) => {
  api.get.mockImplementation((url: string) =>
    url === ROUTE ? Promise.resolve({ data: { data: answer } }) : Promise.resolve({ data: 'text' })
  );
  api.post.mockResolvedValue({ data: { data: answer } });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <LoadTestCard />
    </QueryClientProvider>
  );
};
const part = (name: string) => screen.findByRole('listitem', { name });
const press = async (partName: string, name: string) =>
  fireEvent.click(
    within(await part(partName)).getByRole('button', { name: `${name}: ${partName}` })
  );
const sent = (): unknown[][] => api.post.mock.calls.map((call: unknown[]) => [call[0], call[1]]);
/** An error as the api client throws it. */
const failure = (status: number, data: unknown) =>
  Object.assign(new Error('failed'), { status, data });
const createObjectURL = vi.fn(() => 'blob:x');
const typeAddress = (text = 'stage.example.com') =>
  fireEvent.change(screen.getByLabelText('Address of this site'), { target: { value: text } });

beforeEach(() => {
  vi.clearAllMocks();
  URL.createObjectURL = createObjectURL;
  URL.revokeObjectURL = vi.fn();
});
afterEach(cleanup);

describe('where it shows', () => {
  it.each([
    ['a backend without the routes', () => Promise.reject(failure(404, '<html>'))],
    ['an answer that is not the card', () => Promise.resolve({ data: { data: {} } })],
  ])('%s: no card', async (_what, answer) => {
    show(card());
    cleanup();
    api.get.mockClear();
    api.get.mockImplementation(answer);
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <LoadTestCard />
      </QueryClientProvider>
    );
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(container.textContent).toBe('');
  });

  it('a deployment that is not a test one: no card', async () => {
    show(card());
    await part('Test data');
    cleanup();
    const { container } = show(card({ refusal: 'FRONTEND_URL names app.example.com' }));
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(container.textContent).toBe('');
  });
});

describe('test data', () => {
  it('Create needs the typed address, and the full size says it needs a trial', async () => {
    show(card());
    const data = await part('Test data');
    const trial = within(data).getByRole('button', { name: 'Create trial (2%): Test data' });
    expect(trial).toBeInactive();
    expect(within(data).getByText('Type the address of this site first.')).toBeTruthy();
    expect(within(data).queryByRole('button', { name: 'Remove: Test data' })).toBeNull();
    typeAddress(' stage.example.com ');
    expect(
      within(data).getByRole('button', { name: 'Create full size: Test data' })
    ).toBeInactive();
    expect(within(data).getByText(/needs a trial that passed/)).toBeTruthy();
    fireEvent.click(trial);
    await waitFor(() =>
      expect(sent()).toEqual([
        [
          `${ROUTE}/actions`,
          { action: 'create', scale: 'trial', siteAddress: 'stage.example.com' },
        ],
      ])
    );
  });

  it('running: its progress and Stop only', async () => {
    const progress = {
      slug: 'lt-l-11',
      workspace: 1,
      workspaces: 7,
      step: 'threads',
      done: 500,
      total: 2600,
      stepStartedAt: new Date().toISOString(),
    };
    show(
      complete({
        state: {
          data: { scale: 'trial', phase: 'creating' },
          job: { ...run, kind: 'create', scale: 'trial', progress, waiting: null },
        },
      })
    );
    const data = await part('Test data');
    expect(
      within(data).getByText(/Workspace 1 of 7 \(lt-l-11\) · threads · 500 of 2,600/)
    ).toBeTruthy();
    expect(within(data).getByRole('progressbar').getAttribute('aria-valuenow')).toBe('500');
    const names = within(data)
      .getAllByRole('button')
      .map((each) => each.textContent);
    expect(names).toEqual(['Stop']);
    await press('Test data', 'Stop');
    await waitFor(() => expect(sent()[0]?.[1]).toEqual({ action: 'stop', what: 'job' }));
  });

  it('interrupted creation: Continue or Remove; an interrupted removal: only that', async () => {
    const job = { ...run, status: 'interrupted' as const, scale: 'full' as const, progress: null };
    show(
      complete({
        refusals: refusals({ continue: null, remove: null }),
        state: {
          data: { scale: 'full', phase: 'creating' },
          job: { ...job, kind: 'create', waiting: null },
        },
      })
    );
    const names = async () =>
      within(await part('Test data'))
        .getAllByRole('button')
        .map((each) => each.textContent);
    expect(await names()).toEqual(['Continue', 'Remove']);
    expect(screen.getByText('Interrupted by a restart')).toBeTruthy();
    cleanup();
    show(
      card({
        refusals: refusals({ remove: null }),
        state: {
          data: { scale: 'full', phase: 'removing' },
          job: { ...job, kind: 'remove', waiting: null },
        },
      })
    );
    expect(await names()).toEqual(['Continue removing']);
  });

  it('Remove asks first', async () => {
    show(complete());
    await part('Test data');
    typeAddress();
    await press('Test data', 'Remove');
    expect(api.post).not.toHaveBeenCalled();
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remove' })
    );
    await waitFor(() =>
      expect(sent()[0]?.[1]).toEqual({ action: 'remove', siteAddress: 'stage.example.com' })
    );
  });

  it('waiting for the queue: says how many jobs, "Remove anyway" follows the backend', async () => {
    const waiting = { for: 'queue' as const, since: run.startedAt, jobs: 1000, more: true };
    show(
      complete({
        refusals: refusals({ removeAnyway: 'This is offered after five minutes of waiting' }),
        state: { job: { ...run, kind: 'remove', scale: 'trial', progress: null, waiting } },
      })
    );
    const data = await part('Test data');
    expect(within(data).getByText(/Waiting for 1,000\+ queued jobs/)).toBeTruthy();
    expect(within(data).getByRole('button', { name: 'Remove anyway: Test data' })).toBeInactive();
  });
});

describe('tools', () => {
  it('live mail before the document check ended: only "Start anyway", with its settings', async () => {
    show(complete());
    const live = await part('Live mail');
    expect(within(live).getByRole('button', { name: 'Start: Live mail' })).toBeInactive();
    fireEvent.change(within(live).getByLabelText('Messages per minute'), {
      target: { value: '2.5' },
    });
    await press('Live mail', 'Start anyway');
    await waitFor(() =>
      expect(sent()[0]?.[1]).toEqual({
        action: 'live',
        perMinute: 2.5,
        minutes: 60,
        startAnyway: true,
      })
    );
  });

  it('without test data nothing can be started, not even "anyway"', async () => {
    show(card());
    const live = await part('Live mail');
    expect(within(live).queryByRole('button', { name: 'Start anyway: Live mail' })).toBeNull();
    expect(within(live).getByRole('button', { name: 'Start: Live mail' })).toBeInactive();
  });

  it('a value out of range starts nothing', async () => {
    show(complete());
    const sampler = await part('Sampler');
    fireEvent.change(within(sampler).getByLabelText('Minutes (1–720)'), {
      target: { value: '721' },
    });
    expect(within(sampler).getByRole('button', { name: 'Start: Sampler' })).toBeInactive();
    await press('Sampler', 'Start');
    expect(api.post).not.toHaveBeenCalled();
  });

  it('an import goes to the picked workspace', async () => {
    show(complete());
    const part_ = await part('Import');
    expect(within(part_).getByRole('button', { name: 'Start: Import' })).toBeInactive();
    await chooseOption(within(part_).getByRole('combobox'), 'lt-l-12');
    await press('Import', 'Start');
    await waitFor(() =>
      expect(sent()[0]?.[1]).toEqual({ action: 'import', workspace: 'lt-l-12', messages: 1000 })
    );
  });

  it('a result is downloaded as text; a refusal shows the reason of the server', async () => {
    show(complete({ results: ['sampler'] }));
    expect(
      within(await part('Live mail')).queryByRole('button', {
        name: 'Download result: Live mail',
      })
    ).toBeNull();
    await press('Sampler', 'Download result');
    await waitFor(() => expect(createObjectURL).toHaveBeenCalledTimes(1));
    expect(api.get).toHaveBeenCalledWith(`${ROUTE}/results/sampler`, { responseType: 'text' });
    api.get.mockImplementation((url: string) =>
      url === ROUTE
        ? Promise.resolve({ data: { data: complete() } })
        : Promise.reject(failure(404, '{"success":false,"error":"There is no such result"}'))
    );
    await press('Sampler', 'Download result');
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('There is no such result'));
  });
});

describe('test sessions', () => {
  const ready = {
    status: 'ready' as const,
    agents: 82,
    expiresAt: '2026-12-30T10:10:00.000Z',
    error: null,
  };

  it('new sessions ask first, and name the address of the API', async () => {
    show(complete());
    await press('Test sessions', 'New sessions');
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/ends a load run in progress/)).toBeTruthy();
    expect(api.post).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Make new sessions' }));
    await waitFor(() =>
      expect(sent()[0]?.[1]).toEqual({
        action: 'sessions',
        base: expect.stringMatching(/^https?:\/\//) as string,
      })
    );
  });

  it('the file is offered once', async () => {
    show(complete({ sessionsFile: true, state: { sessions: ready } }));
    await press('Test sessions', 'Download');
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(`${ROUTE}/sessions-file`, undefined, {
        responseType: 'text',
      })
    );
    expect(await screen.findByText(/The file was downloaded/)).toBeTruthy();
    expect(
      within(await part('Test sessions')).queryByRole('button', { name: 'Download: Test sessions' })
    ).toBeNull();
  });
});

describe('the mock AI', () => {
  it('a service of its own: no buttons, and what to start on the server', async () => {
    show(
      card({
        mockAnswers: false,
        owner: { split: true, cores: null, memoryMb: null, memoryLimitMb: null },
      })
    );
    const mock = await part('Mock AI');
    expect(within(mock).queryAllByRole('button')).toHaveLength(0);
    expect(within(mock).getByText(/start mock-llm on the server/)).toBeTruthy();
  });

  it('a request that is refused shows the reason of the server', async () => {
    show(card());
    await part('Mock AI');
    api.post.mockRejectedValue(failure(409, { success: false, error: 'Create needs the mock AI' }));
    await press('Mock AI', 'Stop');
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Create needs the mock AI'));
  });
});

describe('a worker or a database that does not answer', () => {
  const silent = 'The worker process does not answer';
  const allOff = (reason: string) =>
    Object.fromEntries(Object.keys(refusals()).map((name) => [name, reason])) as LoadTestRefusals;

  it('a restart: typed values, results and the last run stay, each button says why it is off', async () => {
    const answer = complete({ results: ['live'] });
    show(answer);
    await part('Test data');
    typeAddress('stage.example.com');
    const gone = { ...answer, owner: null, refusals: allOff(silent) };
    api.post.mockResolvedValue({ data: { data: gone } });
    await press('Document check', 'Start');
    expect(await screen.findByText(/It may be restarting/)).toBeTruthy();
    expect(screen.queryByText(/Not available here/)).toBeNull();
    expect(screen.getByLabelText<HTMLInputElement>('Address of this site').value).toBe(
      'stage.example.com'
    );
    expect(screen.getByRole('button', { name: 'Download result: Live mail' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Start: Sampler' })).toBeInactive();
  });

  it('a slow database: not "None on this server", and no Create', async () => {
    show(card({ workspaces: null, refusals: allOff('The database does not answer in time') }));
    const data = await part('Test data');
    expect(within(data).getByText(/database did not answer in time/)).toBeTruthy();
    expect(within(data).queryAllByRole('button')).toHaveLength(0);
  });
});

describe('how often it asks', () => {
  const asked = () => api.get.mock.calls.length;
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
  afterEach(() => vi.useRealTimers());

  it.each([
    ['idle: once a minute', () => card(), 1],
    ['worker away: every 5 seconds', () => card({ owner: null }), 6],
    ['database slow: every 5 seconds', () => card({ workspaces: null }), 6],
  ])('%s', async (_what, answer, times) => {
    show(answer());
    await part('Mock AI');
    await vi.advanceTimersByTimeAsync(27_000);
    expect(asked()).toBe(times);
  });

  it('a deployment that is not a test one is asked once', async () => {
    show(card({ refusal: 'why' }));
    await vi.advanceTimersByTimeAsync(200_000);
    expect(asked()).toBe(1);
  });

  it('a backend without the routes is asked once', async () => {
    api.get.mockRejectedValue(failure(404, '<html>'));
    render(
      <QueryClientProvider client={new QueryClient()}>
        <LoadTestCard />
      </QueryClientProvider>
    );
    await vi.advanceTimersByTimeAsync(200_000);
    expect(asked()).toBe(1);
  });
});

it('an older answer that arrives after the action does not replace it', async () => {
  show(complete());
  await part('Sampler');
  let old: (value: unknown) => void = () => undefined;
  api.get.mockImplementation(() => new Promise((resolve) => (old = resolve)));
  api.post.mockRejectedValueOnce(failure(409, { success: false, error: 'why' }));
  // The refusal asks for the card again; that answer stays under way.
  await press('Sampler', 'Start');
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('why'));
  const sampler = { ...run, settings: { minutes: 90 }, endsAt: null, progress: null };
  const now = complete({ state: { tools: { live: null, import: null, sampler } } });
  api.post.mockResolvedValue({ data: { data: now } });
  await press('Sampler', 'Start');
  await screen.findByRole('button', { name: 'Stop: Sampler' });
  old({ data: { data: complete() } });
  await new Promise((resolve) => setTimeout(resolve, 30));
  expect(screen.getByRole('button', { name: 'Stop: Sampler' })).toBeTruthy();
});

it('an empty field is named, and "start anyway" is not promised without its button', async () => {
  show(
    complete({
      refusals: refusals({
        import: 'The document check has not ended. Wait for it, or start anyway',
        importAnyway: null,
      }),
    })
  );
  const box = within(await part('Import'));
  const start = box.getByRole('button', { name: 'Start: Import' });
  expect(start).toBeInactive();
  expect(box.queryByText(/start anyway/)).toBeNull();
  const reason = box.getByText('Choose the test workspace first.');
  expect(start.getAttribute('aria-describedby')).toBe(reason.id);
});

it('a sessions file that was taken is not offered again after a reload', async () => {
  const sessions = { status: 'ready' as const, agents: 82, expiresAt: null, error: null };
  show(complete({ sessionsFile: false, state: { sessions } }));
  const box = within(await part('Test sessions'));
  expect(box.queryByRole('button', { name: 'Download: Test sessions' })).toBeNull();
  expect(box.getByText(/The file was downloaded/)).toBeTruthy();
});
