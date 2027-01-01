/**
 * Settings › Sign-in (2026-12-31): the two-factor policy, SSO and SCIM in one tab. SSO and SCIM
 * were tabs of their own behind "Show advanced settings"; they are now advanced sections, and
 * their old addresses still open them.
 */
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, act, fireEvent } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';

type MockUser = { id: number; role: string; organizationRole?: string } | null;
let mockUser: MockUser = null;

vi.mock('@/stores/authStore', () => ({
  useAuthStore: vi.fn((selector: (state: { user: MockUser }) => unknown) =>
    selector({ user: mockUser })
  ),
}));
vi.mock('@/features/settings/components/ProfileSettings', () => ({
  ProfileSettings: () => <div data-testid="profile-content" />,
}));
vi.mock('@/features/settings/components/NotificationPreferencesSettings', () => ({
  NotificationPreferencesSettings: () => <div />,
}));
vi.mock('@/features/settings/components/RulesSettings', () => ({
  RulesSettings: () => <div />,
}));
vi.mock('@/features/settings/components/SecuritySettings', () => ({
  SecuritySettings: () => <div data-testid="policy-content" />,
}));
vi.mock('@/features/settings/components/SSOConfigSettings', () => ({
  SSOConfigSettings: () => <div data-testid="sso-content" />,
}));
vi.mock('@/features/settings/components/SCIMConfigSettings', () => ({
  SCIMConfigSettings: () => <div data-testid="scim-content" />,
}));

import { useAdvancedStore } from '@/features/settings/advanced';
import { SettingsPage } from '@/pages/SettingsPage';

const Address = () => {
  const location = useLocation();
  return <span data-testid="address">{`${location.search}${location.hash}`}</span>;
};
const renderAt = (address = '/settings') =>
  render(
    <MemoryRouter initialEntries={[address]}>
      <SettingsPage />
      <Address />
    </MemoryRouter>
  );
const tabNames = () => screen.getAllByRole('button').map((tab) => tab.textContent);

describe('Settings › Sign-in', () => {
  beforeEach(() => {
    useAdvancedStore.setState({ show: null });
    mockUser = { id: 21, role: 'user', organizationRole: 'org_admin' };
  });
  afterEach(cleanup);

  it('Advanced off: a workspace admin has the tab with the two-factor policy only', () => {
    renderAt('/settings#sign-in');
    expect(screen.getByTestId('policy-content')).toBeInTheDocument();
    expect(tabNames()).toContain('Sign-in');
    expect(tabNames()).toContain('Two-factor policy');
    expect(tabNames()).not.toContain('SSO');
    expect(tabNames()).not.toContain('SCIM');
  });

  it('the old addresses open the section and show the new address', () => {
    renderAt('/settings#sso');
    expect(screen.getByTestId('sso-content')).toBeInTheDocument();
    expect(screen.getByTestId('address')).toHaveTextContent('#sign-in/sso');
    cleanup();
    renderAt('/settings?tab=scim');
    expect(screen.getByTestId('scim-content')).toBeInTheDocument();
    expect(screen.getByTestId('address').textContent).toBe('#sign-in/scim');
    cleanup();
    renderAt('/settings#organization/security');
    expect(screen.getByTestId('policy-content')).toBeInTheDocument();
    expect(screen.getByTestId('address')).toHaveTextContent('#sign-in/security');
  });

  it('a moved address keeps the rest of its query', () => {
    renderAt('/settings?tab=sso&from=invite');
    expect(screen.getByTestId('sso-content')).toBeInTheDocument();
    expect(screen.getByTestId('address').textContent).toBe('?from=invite#sign-in/sso');
  });

  it('switching Advanced on shows SSO and SCIM at once, without a reload', () => {
    renderAt('/settings#sign-in');
    expect(tabNames()).not.toContain('SSO');
    act(() => {
      useAdvancedStore.setState({ show: true });
    });
    expect(tabNames()).toContain('SSO');
    expect(tabNames()).toContain('SCIM');
  });

  it('switching Advanced off on SSO goes to the two-factor policy, not away from the tab', () => {
    useAdvancedStore.setState({ show: true });
    renderAt('/settings#sign-in/sso');
    expect(screen.getByTestId('sso-content')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('switch', { name: 'Show advanced settings' }));
    expect(screen.getByTestId('policy-content')).toBeInTheDocument();
    expect(screen.getByTestId('address')).toHaveTextContent('#sign-in/security');
  });

  it('CONTROL: a moderator has no Sign-in tab, by its new or its old addresses', () => {
    mockUser = { id: 22, role: 'user', organizationRole: 'moderator' };
    for (const address of [
      '/settings#sign-in/sso',
      '/settings#sso',
      '/settings#organization/security',
    ]) {
      renderAt(address);
      expect(tabNames()).not.toContain('Sign-in');
      expect(screen.getByTestId('profile-content')).toBeInTheDocument();
      expect(screen.queryByTestId('sso-content')).toBeNull();
      expect(screen.queryByTestId('policy-content')).toBeNull();
      cleanup();
    }
  });
});
