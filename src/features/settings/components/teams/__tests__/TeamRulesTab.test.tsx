import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const svc = vi.hoisted(() => ({ teamRules: vi.fn() }));
vi.mock('../../../services/teamBuilder.service', () => ({ teamBuilderService: svc }));
const calls = vi.hoisted(() => ({
  spam: vi.fn(),
  prompt: vi.fn(),
  detection: vi.fn(),
  priority: vi.fn(),
  routing: vi.fn(),
}));
vi.mock('@/services/settings.service', () => ({
  settingsService: { updateSpamRule: calls.spam, updatePromptTemplate: calls.prompt },
}));
vi.mock('@/features/settings/services/detectionRule.service', () => ({
  detectionRuleService: { update: calls.detection },
}));
vi.mock('@/features/settings/services/priorityRule.service', () => ({
  priorityRuleService: { update: calls.priority },
}));
vi.mock('@/features/settings/services/routingRule.service', () => ({
  routingRuleService: { update: calls.routing },
}));
const toastError = vi.hoisted(() => vi.fn());
vi.mock('@/lib/toast', () => ({ toast: { error: toastError } }));

// The SLA editor has its own suites; here only which team it is given.
vi.mock('../../SLAConfigSettings', () => ({
  SLAConfigSettings: ({ teamId }: { teamId?: number }) => <p>SLA editor for team {teamId}</p>,
}));

import { TeamRulesTab } from '../TeamRulesTab';

const rowsOf = (active: boolean | null) => ({
  items: [
    { id: 7, label: 'Refund words', active, matchCount: 2, lastMatchedAt: null, createdAt: null },
    {
      id: 8,
      label: 'Late parcel',
      active: false,
      matchCount: 0,
      lastMatchedAt: null,
      createdAt: null,
    },
  ],
  total: 2,
  page: 1,
  pageSize: 50,
});

const renderTab = (flow: string) =>
  render(
    <MemoryRouter>
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <TeamRulesTab teamId={5} flow={flow} counted={false} />
      </QueryClientProvider>
    </MemoryRouter>
  );

beforeEach(() => {
  svc.teamRules.mockResolvedValue(rowsOf(true));
  for (const call of Object.values(calls)) call.mockResolvedValue({ success: true });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('TeamRulesTab: SLA targets', () => {
  it("shows the SLA editor on the team's rows, not a list with a link to Settings", () => {
    renderTab('sla');
    expect(screen.getByText('SLA editor for team 5')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Edit these rules in Settings' })).toBeNull();
    expect(svc.teamRules).not.toHaveBeenCalled();
  });

  it('CONTROL: another flow still lists its rules', async () => {
    renderTab('categories');
    expect(await screen.findByText('Refund words')).toBeTruthy();
    expect(screen.queryByText(/SLA editor/)).toBeNull();
  });
});

describe('TeamRulesTab: switching a rule on the team page', () => {
  it.each([
    ['spam', calls.spam, { active: false }],
    ['detection', calls.detection, { active: false }],
    ['priority', calls.priority, { active: false }],
    ['prompts', calls.prompt, { active: false }],
    ['routing', calls.routing, { enabled: false }],
  ])(
    '%s: the switch sends only the flag through the call its Settings page makes',
    async (flow, call, body) => {
      renderTab(flow);
      fireEvent.click(await screen.findByRole('switch', { name: 'Refund words' }));
      await waitFor(() => expect(call).toHaveBeenCalledWith(7, body));
      expect(call).toHaveBeenCalledTimes(1);
      for (const other of Object.values(calls))
        if (other !== call) expect(other).not.toHaveBeenCalled();
    }
  );

  it('switching a rule that is off sends on, and the list is read again', async () => {
    renderTab('spam');
    fireEvent.click(await screen.findByRole('switch', { name: 'Late parcel' }));
    await waitFor(() => expect(calls.spam).toHaveBeenCalledWith(8, { active: true }));
    await waitFor(() => expect(svc.teamRules).toHaveBeenCalledTimes(2));
  });

  it('a refused switch shows the server text and reads the list again', async () => {
    calls.routing.mockRejectedValue({
      response: { status: 409, data: { error: 'Another team already routes this pattern.' } },
    });
    renderTab('routing');
    fireEvent.click(await screen.findByRole('switch', { name: 'Refund words' }));
    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith('Another team already routes this pattern.')
    );
    await waitFor(() => expect(svc.teamRules).toHaveBeenCalledTimes(2));
  });

  it('while one switch is being saved a second press does nothing', async () => {
    let finish: (value: unknown) => void = () => {};
    calls.spam.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    renderTab('spam');
    fireEvent.click(await screen.findByRole('switch', { name: 'Refund words' }));
    fireEvent.click(screen.getByRole('switch', { name: 'Late parcel' }));
    expect(calls.spam).toHaveBeenCalledTimes(1);
    finish({ success: true });
    await waitFor(() => expect(svc.teamRules).toHaveBeenCalledTimes(2));
  });

  it.each(['response', 'contradiction'])(
    'CONTROL: %s has no call to switch a rule, so its state stays read-only',
    async (flow) => {
      renderTab(flow);
      expect(await screen.findByText('On')).toBeTruthy();
      expect(screen.queryByRole('switch')).toBeNull();
    }
  );

  it('CONTROL: a flow with no on/off column shows a dash and no switch', async () => {
    svc.teamRules.mockResolvedValue(rowsOf(null));
    renderTab('categories');
    expect(await screen.findByText('Refund words')).toBeTruthy();
    expect(screen.queryByRole('switch', { name: 'Refund words' })).toBeNull();
  });
});
