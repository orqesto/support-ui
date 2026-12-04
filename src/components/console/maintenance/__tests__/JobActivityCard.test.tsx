/** Console → Maintenance → background job activity: the server's own answer shape, over a mocked transport. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const api = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('@/lib/api-client', () => ({ apiClient: api }));

import { JobActivityCard } from '../JobActivityCard';

const job = (over: Record<string, unknown>) => ({
  job: 'holdRecheckSweep',
  label: 'On-hold recheck',
  mode: 'gated',
  schedule: { kind: 'interval', minutes: 5 },
  partOf: null,
  record: 'ok',
  lastRunAt: 1796307798518,
  lastSkipAt: null,
  skips: 0,
  lastFailedSkipAt: null,
  failedSkips: 0,
  lastFoundWorkAt: null,
  backstopFoundWork: 0,
  backstopWorkspaces: [],
  backstopWorkspacesTotal: 0,
  failedRuns: 0,
  lastFailedRunAt: null,
  countingSince: null,
  lastOutcome: null,
  ...over,
});
const report = (over: Record<string, unknown> = {}) => ({
  recordsAvailable: true,
  recordsProblem: null,
  jobs: [
    job({}),
    job({
      job: 'mailpoll-gmail',
      label: 'Gmail polls',
      skips: 85,
      failedSkips: 151,
      backstopFoundWork: 5,
      backstopWorkspaces: [
        { organizationId: 246, count: 2 },
        { organizationId: 4, count: 1 },
      ],
      backstopWorkspacesTotal: 4,
      failedRuns: null,
    }),
    job({ job: 'cleanupSchedule', label: 'Nightly cleanup', mode: 'daily', skips: null }),
  ],
  unscopedWrites: {
    countingSince: 1796307704709,
    writers: [{ writer: 'mailpoll', marks: 30 }],
    total: 2,
    truncated: true,
  },
  mail: {
    statusUnreliable: 1,
    mailboxes: [{ organizationId: 250, sourceId: 64, flagEndsAt: 1804083760288 }],
    includesRemovedMailboxes: true,
    statusUnreliableEver: 6,
    spamGaveUp: 2,
    spamSweepFailed: 38,
  },
  loginCache: {
    process: null,
    keptLonger: false,
    since: 1796307808868,
    reasons: [{ code: 'starting', text: 'this process has not joined yet', until: null }],
    noted: { slow_redis: 3 },
  },
  ...over,
});
const mount = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <JobActivityCard />
    </QueryClientProvider>
  );
const rowOf = async (id: string) =>
  within((await screen.findByTestId(`activity-${id}`)).closest('tr') as HTMLElement);

beforeEach(() => {
  api.get.mockResolvedValue({ data: { success: true, data: report() } });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('JobActivityCard', () => {
  it('shows each mode, the counts and the workspaces the backstop found work in', async () => {
    mount();
    const mail = await rowOf('mailpoll-gmail');
    expect(mail.getByText('Only when something changed')).toBeInTheDocument();
    expect(mail.getByText('85')).toBeInTheDocument();
    expect(mail.getByText('151')).toBeInTheDocument();
    expect(mail.getByText('workspace 246: 2, workspace 4: 1, and 2 more')).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/api/admin/maintenance/job-activity');
  });

  it('a number nobody counts is "not known"; a counted zero is 0', async () => {
    mount();
    expect((await rowOf('mailpoll-gmail')).getByText('not known')).toBeInTheDocument();
    const counted = await rowOf('holdRecheckSweep');
    expect(counted.queryByText('not known')).toBeNull();
    expect(counted.getAllByText('0')).toHaveLength(4);
  });

  it('names the causes', async () => {
    mount();
    expect(await screen.findByTestId('cause-writes')).toHaveTextContent(
      'mailpoll: 30 (of 2 writers)'
    );
    expect(screen.getByTestId('cause-mail')).toHaveTextContent(
      '1 now (removed mailboxes included)'
    );
    expect(screen.getByTestId('cause-mail')).toHaveTextContent('Workspace 250, mailbox 64');
    expect(screen.getByTestId('cause-login')).toHaveTextContent('this process has not joined yet');
    expect(screen.getByTestId('cause-login')).toHaveTextContent('slow redis 3×');
  });

  it('the records cannot be read: says so, and shows no number at all', async () => {
    const unread = job({
      record: 'unreadable',
      lastRunAt: null,
      skips: null,
      failedSkips: null,
      backstopFoundWork: null,
      backstopWorkspaces: null,
      backstopWorkspacesTotal: null,
      failedRuns: null,
    });
    api.get.mockResolvedValue({
      data: {
        data: report({
          recordsAvailable: false,
          recordsProblem: 'redis_silent',
          jobs: [unread],
          unscopedWrites: null,
          mail: null,
          loginCache: null,
        }),
      },
    });
    mount();
    expect(await screen.findByText(/Redis did not answer in time/)).toBeInTheDocument();
    const row = await rowOf('holdRecheckSweep');
    expect(row.getAllByText('not known')).toHaveLength(5);
    expect(row.queryByText('0')).toBeNull();
    for (const cause of ['writes', 'mail', 'login'])
      expect(screen.getByTestId(`cause-${cause}`)).toHaveTextContent('not known');
  });

  it('no jobs listed: says so', async () => {
    api.get.mockResolvedValue({ data: { data: report({ jobs: [] }) } });
    mount();
    expect(await screen.findByText('The server lists no jobs.')).toBeInTheDocument();
  });

  it('an older backend without the route: no card, no error', async () => {
    api.get.mockRejectedValue(Object.assign(new Error('x'), { status: 404, data: '<html>' }));
    const { container } = mount();
    await vi.waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  it.each([
    [
      'refused',
      Object.assign(new Error('Admin access required'), {
        status: 403,
        data: { error: 'Admin access required' },
      }),
    ],
    [
      'failed',
      Object.assign(new Error('A server error occurred.'), {
        status: 500,
        data: { error: 'A server error occurred.' },
      }),
    ],
  ])('%s: the reason and a way to try again', async (_name, error) => {
    api.get.mockRejectedValueOnce(error);
    mount();
    expect(await screen.findByText(error.message)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('activity-mailpoll-gmail')).toBeInTheDocument();
  });

  it('an answer without a job list is an error, not "no jobs"', async () => {
    api.get.mockResolvedValue({ data: { data: {} } });
    mount();
    expect(await screen.findByText(/could not be read/)).toBeInTheDocument();
  });
});

describe('an unreadable list of writers', () => {
  it('is "not known", not "none"', async () => {
    api.get.mockResolvedValue({
      data: {
        data: report({
          unscopedWrites: { countingSince: 1, writers: null, total: null, truncated: false },
        }),
      },
    });
    mount();
    expect(await screen.findByTestId('cause-writes')).toHaveTextContent('not known');
    expect(screen.getByTestId('cause-writes')).not.toHaveTextContent('None counted');
  });
});
