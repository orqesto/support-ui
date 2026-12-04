import { useHipaaModeStore } from '@/stores/hipaaModeStore';
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { TeamPlanNotice } from '../TeamPlanNotice';
import type { TeamPlan } from '@/services/department.service';

let billing = true;
let canViewSubscription = true;
vi.mock('@/hooks/useBackendVersion', () => ({
  useBackendVersion: () => ({ data: { billingEnabled: billing } }),
}));
vi.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({ hasPermission: () => canViewSubscription }),
}));

beforeEach(() => {
  billing = true;
  canViewSubscription = true;
});
afterEach(cleanup);
const renderNotice = (teamPlan?: TeamPlan | null, showTeamsLink = false) =>
  render(
    <MemoryRouter>
      <TeamPlanNotice teamPlan={teamPlan ?? undefined} showTeamsLink={showTeamsLink} />
    </MemoryRouter>
  );

describe('TeamPlanNotice', () => {
  it('singular limit', () => {
    renderNotice({ activeTeams: 2, teamLimit: 1, overLimit: true });
    expect(screen.getByTestId('team-plan-notice')).toHaveTextContent(
      'Your plan allows 1 team; 2 are on. Upgrade or switch some off.'
    );
    expect(screen.getByRole('link', { name: 'Upgrade plan' })).toHaveAttribute('href', '/pricing');
    expect(screen.queryByRole('link', { name: 'Manage teams' })).toBeNull();
  });
  it('plural limit, with the Teams link on the dashboard', () => {
    renderNotice({ activeTeams: 4, teamLimit: 3, overLimit: true }, true);
    expect(screen.getByTestId('team-plan-notice')).toHaveTextContent(
      'Your plan allows 3 teams; 4 are on. Upgrade or switch some off.'
    );
    expect(screen.getByRole('link', { name: 'Manage teams' })).toHaveAttribute(
      'href',
      '/settings?tab=teams'
    );
  });
  it('no billing on this install: the text stays, no Upgrade link', () => {
    billing = false;
    renderNotice({ activeTeams: 2, teamLimit: 1, overLimit: true }, true);
    expect(screen.getByTestId('team-plan-notice')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Upgrade plan' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Manage teams' })).toBeInTheDocument();
  });
  it('no VIEW_SUBSCRIPTION: no Upgrade link', () => {
    canViewSubscription = false;
    renderNotice({ activeTeams: 2, teamLimit: 1, overLimit: true });
    expect(screen.queryByRole('link', { name: 'Upgrade plan' })).toBeNull();
  });
  it.each([
    ['within limit', { activeTeams: 1, teamLimit: 1, overLimit: false }],
    ['missing', undefined],
    ['null', null],
  ])('shows nothing when %s', (_name, plan) => {
    const { container } = renderNotice(plan as TeamPlan | null | undefined);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('HIPAA mode', () => {
  afterEach(() => useHipaaModeStore.setState({ hipaaMode: false, settled: false }));
  it.each([true, false])('mode %s: an upgrade is offered only when off', (on) => {
    useHipaaModeStore.setState({ hipaaMode: on, settled: true });
    billing = !on;
    renderNotice({ activeTeams: 2, teamLimit: 1, overLimit: true });
    const text = screen.getByTestId('team-plan-notice').textContent;
    expect(text).toContain(on ? 'Switch some off.' : 'Upgrade or switch some off.');
    expect(/upgrade/i.test(text)).toBe(!on);
  });
});
