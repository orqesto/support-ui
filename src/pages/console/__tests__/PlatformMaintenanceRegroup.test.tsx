/**
 * Console → Maintenance after the regrouping of 2026-12-30: each thing has one place. Search
 * diagnostics is on System and the global-admin memberships on Users; a report read before one
 * repair sits inside that repair; what the jobs did is inside the Background jobs card; the
 * "Repairs allowed" switch is in the page header. Real page and services over a mocked transport.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const api = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
}));
vi.mock('@/lib/api-client', () => ({ apiClient: api }));
vi.mock('@/hooks/usePlatformAdmin', () => ({
  usePlatformSyncCheckpoints: () => ({ isLoading: false, data: [] }),
  useClearSyncCheckpoints: () => ({ mutateAsync: vi.fn() }),
  usePlatformWorkspaces: () => ({
    isLoading: false,
    data: { data: [{ id: 12, name: 'Example Workspace' }] },
  }),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { PlatformMaintenance } from '../PlatformMaintenance';

const renderPage = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <PlatformMaintenance />
    </QueryClientProvider>
  );

beforeEach(() => {
  api.get.mockReset();
  api.get.mockImplementation((url: string) =>
    url === '/api/system/maintenance'
      ? Promise.resolve({
          data: { data: { jobs: [], repairs: { allowed: true, source: 'console' } } },
        })
      : Promise.resolve({ data: { data: {} } })
  );
});
afterEach(cleanup);

describe('PlatformMaintenance: one place for each thing (2026-12-30)', () => {
  it('search diagnostics and the global-admin memberships are on other pages', async () => {
    renderPage();
    await screen.findByText('Sync checkpoints');
    expect(screen.queryByText('Global-admin memberships')).toBeNull();
    expect(screen.queryByText('Search diagnostics')).toBeNull();
  });

  it('the report read before a repair sits inside that repair, not in the list', async () => {
    renderPage();
    const repair = await screen.findByTestId('repair-repair-relayed-direction');
    const report = within(repair).getByTestId('repair-relayed-fusion-report');
    // CONTROL: no second copy as a row of its own.
    expect(screen.getAllByTestId('repair-relayed-fusion-report')).toEqual([report]);
    expect(within(report).queryByRole('button', { name: 'Apply' })).toBeNull();
  });

  it('what the jobs did is inside the Background jobs card', async () => {
    renderPage();
    const activity = await screen.findByTestId('job-activity');
    const jobsCard = screen.getByText('Background jobs').closest('[class*="rounded"]');
    expect(jobsCard?.contains(activity)).toBe(true);
    expect(screen.queryByText('Background job activity')).toBeNull();
  });

  it('the repairs switch is in the page header, once', async () => {
    renderPage();
    await screen.findByText('Sync checkpoints');
    const toggle = screen.getByRole('switch', { name: 'Repairs allowed' });
    const title = screen.getByRole('heading', { name: 'Maintenance' });
    // The header holds the title and the switch; the Repairs card does not hold the switch.
    expect(title.parentElement?.parentElement?.contains(toggle)).toBe(true);
    expect(screen.getAllByRole('switch', { name: 'Repairs allowed' })).toHaveLength(1);
  });
});
