/**
 * Console → Maintenance, Background jobs: the jobs are grouped by what they are for, and a group
 * is closed until opened unless a person must look at it (2026-12-30; the card was 47 rows in
 * three lists by schedule). Real page and services over a mocked transport, plus the grouping
 * itself against the list of jobs the backend sends today.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn() }));
vi.mock('@/lib/api-client', () => ({ apiClient: api }));
vi.mock('@/hooks/usePlatformAdmin', () => ({
  usePlatformSyncCheckpoints: () => ({ isLoading: false, data: [] }),
  useClearSyncCheckpoints: () => ({ mutateAsync: vi.fn() }),
  usePlatformWorkspaces: () => ({ isLoading: false, data: { data: [] } }),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { PlatformMaintenance, describeProgress } from '../PlatformMaintenance';
import { JOB_GROUPS, groupJobs } from '@/components/console/maintenance/jobGroups';

const job = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  label: `Label of ${id}`,
  does: 'Does a thing.',
  whenOff: 'The thing is not done.',
  schedule: { kind: 'interval', minutes: 15 },
  enabled: true,
  lastRun: { at: '2026-12-30T10:00:00.000Z', outcome: 'ok' },
  nextRunAt: null,
  ...over,
});

const renderWith = (jobs: unknown[]) => {
  api.get.mockImplementation((url: string) =>
    url === '/api/system/maintenance'
      ? Promise.resolve({ data: { data: { jobs, repairs: { allowed: true, source: 'console' } } } })
      : Promise.resolve({ data: { data: {} } })
  );
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <PlatformMaintenance />
    </QueryClientProvider>
  );
};
const list = (groupId: string) =>
  document.getElementById(`job-group-list-${groupId}`) as HTMLElement;

beforeEach(() => {
  api.get.mockReset();
});
afterEach(cleanup);

describe('Background jobs: groups on the page', () => {
  it('a group whose jobs are all on and fine starts closed, and opens on a click', async () => {
    renderWith([job('lostJobSweep'), job('slaBreachMonitoring')]);
    const group = await screen.findByTestId('job-group-mail');
    expect(within(group).getByText('2 jobs')).toBeTruthy();
    expect(list('mail').hidden).toBe(true);
    const header = screen.getByRole('button', { name: 'Threads and mail' });
    expect(header.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(header);
    expect(list('mail').hidden).toBe(false);
    expect(header.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('switch', { name: 'Label of lostJobSweep' })).toBeTruthy();
  });

  it('a group with a job switched off or failed starts open and says how many', async () => {
    renderWith([
      job('cleanupSchedule', { enabled: false }),
      job('workspaceFilePurges'),
      job('confluenceSync', { lastRun: { at: '2026-12-30T10:00:00.000Z', outcome: 'failed' } }),
    ]);
    const cleanupGroup = await screen.findByTestId('job-group-cleanup');
    expect(list('cleanup').hidden).toBe(false);
    expect(within(cleanupGroup).getByText('1 off')).toBeTruthy();
    expect(list('knowledge').hidden).toBe(false);
    expect(within(screen.getByTestId('job-group-knowledge')).getByText('1 failed')).toBeTruthy();
  });

  it('the retention jobs are always shown', async () => {
    renderWith([job('trialsAndRetention'), job('lostJobSweep')]);
    await screen.findByTestId('job-group-retention');
    expect(list('retention').hidden).toBe(false);
    // CONTROL: the other group in the same render is closed.
    expect(list('mail').hidden).toBe(true);
  });

  it('a diagnostic that is off is its normal state: the group stays closed, no "off" count', async () => {
    renderWith([job('dbActivityRecorder', { enabled: false })]);
    const group = await screen.findByTestId('job-group-diagnostics');
    expect(list('diagnostics').hidden).toBe(true);
    expect(within(group).queryByText('1 off')).toBeNull();
  });

  it('a job the page has no group for is shown, open, under Other', async () => {
    renderWith([job('aJobFromANewerBackend'), job('lostJobSweep')]);
    await screen.findByTestId('job-group-other');
    expect(list('other').hidden).toBe(false);
    expect(within(list('other')).getByTestId('job-aJobFromANewerBackend')).toBeTruthy();
  });
});

describe('Background jobs: the grouping', () => {
  // The job ids the backend sent on 2026-12-30.
  const BACKEND_JOBS = [
    'holdRecheckSweep',
    'staleSendingSweep',
    'slaBreachMonitoring',
    'parkedMessageSweep',
    'deferredCatchupSweep',
    'categoryLanguageVariants',
    'lostJobSweep',
    'contentWordsSweep',
    'performanceIndexes',
    'workspaceFilePurges',
    'deletedNoteFiles',
    'spamLogLinkSweep',
    'rfc822BackfillSweep',
    'addressHeadersSweep',
    'zendeskImports',
    'aiProviderRecoverySweep',
    'importProgressSampler',
    'dbActivityRecorder',
    'kbStaleCleanup',
    'emailStaleCleanup',
    'confluenceSync',
    'trialsAndRetention',
    'abandonedSignupCleanup',
    'cleanupSchedule',
    'billingAnomalyScan',
    'learningAnalyzerScan',
    'kbConsolidationScan',
    'kbSuggestionExpiry',
    'slackPostRetention',
    'staleScimGroupSweep',
    'staleDocumentScan',
    'kbRejectPurge',
    'kbTextSearchLanguage',
    'speedToLeadDigest',
    'aiProviderAudit',
    'reconcileRoutingEvents',
    'reconcileSeedingOrgs',
    'seedRuleLibrary',
    'reconcileStorageMigrations',
    'repairTeamPrefixes',
    'threadSignalBackfill',
    'webhookRoutesBackfill',
    'acknowledgmentTurnRepair',
    'personTurnRepair',
    'retiredRepairs',
    'signalsBackfill',
    'stampRetentionDeadlines',
  ];

  it('every job of today has a group, and none is in two', () => {
    const grouped = JOB_GROUPS.flatMap((group) => group.jobs);
    expect(new Set(grouped).size).toBe(grouped.length);
    expect([...grouped].sort()).toEqual([...BACKEND_JOBS].sort());
  });

  it('inside a group: failed first, then switched off, then the rest in the order sent', () => {
    const [mail] = groupJobs([
      { id: 'holdRecheckSweep', enabled: true },
      { id: 'lostJobSweep', enabled: false },
      { id: 'slaBreachMonitoring', enabled: true, lastRun: { outcome: 'failed' } },
      { id: 'zendeskImports', enabled: true },
    ]);
    expect(mail.jobs.map((entry) => entry.id)).toEqual([
      'slaBreachMonitoring',
      'lostJobSweep',
      'holdRecheckSweep',
      'zendeskImports',
    ]);
  });

  it('no job is lost or doubled, whatever the backend sends', () => {
    const jobs = [...BACKEND_JOBS, 'aJobFromANewerBackend'].map((id) => ({ id, enabled: true }));
    const out = groupJobs(jobs).flatMap((entry) => entry.jobs.map((entry2) => entry2.id));
    expect([...out].sort()).toEqual(jobs.map((entry) => entry.id).sort());
  });
});

describe('Background jobs: a run that was held', () => {
  const HELD = 'repairs are switched off';
  const startup = { schedule: { kind: 'startup' } };
  const ranAt = '2026-12-30T10:00:00.000Z';

  it('in words: "Not run" with the reason, never "In progress"', () => {
    expect(describeProgress({ done: false, held: HELD })).toBe(`Not run: ${HELD}`);
    // CONTROL: the same run without the reason is work under way.
    expect(describeProgress({ done: false })).toBe('In progress');
    // Only a reason in words counts.
    expect(describeProgress({ done: false, held: true })).toBe('In progress');
  });

  it('its row says so and shows no green OK badge', async () => {
    renderWith([
      job('personTurnRepair', {
        ...startup,
        lastRun: { at: ranAt, outcome: 'ok', progress: { done: false, held: HELD } },
      }),
      job('acknowledgmentTurnRepair', {
        ...startup,
        lastRun: { at: ranAt, outcome: 'ok', progress: { done: false } },
      }),
    ]);
    const group = await screen.findByTestId('job-group-one-time');
    fireEvent.click(within(group).getByRole('button', { name: /One-time work/ }));

    const heldRow = within(group).getByTestId('job-personTurnRepair');
    expect(within(heldRow).getByTestId('job-progress-personTurnRepair')).toHaveTextContent(
      `Not run: ${HELD}`
    );
    expect(within(heldRow).queryByText('OK')).not.toBeInTheDocument();
    expect(within(heldRow).getByText('Not run')).toBeInTheDocument();
    expect(heldRow).not.toHaveTextContent('In progress');

    // CONTROL: a run that did work keeps its OK badge and "In progress".
    const ranRow = within(group).getByTestId('job-acknowledgmentTurnRepair');
    expect(within(ranRow).getByText('OK')).toBeInTheDocument();
    expect(ranRow).toHaveTextContent('In progress');
  });

  it('a held run that was recorded as failed keeps its Failed badge', async () => {
    renderWith([
      job('personTurnRepair', {
        ...startup,
        lastRun: {
          at: ranAt,
          outcome: 'failed',
          error: 'Did not run',
          progress: { done: false, held: 'whether repairs are allowed could not be read' },
        },
      }),
    ]);
    const row = await screen.findByTestId('job-personTurnRepair');
    expect(within(row).getByText('Failed')).toBeInTheDocument();
    expect(within(row).queryByText('Not run')).not.toBeInTheDocument();
  });
});
