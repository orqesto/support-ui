/**
 * Routing skills (Settings › Rules since 2026-12-31; it was under Workspace) is all editing and
 * every call needs manage_routing_rules: admins and moderators see it; a support agent does not
 * (staging 2026-11-03: the agent saw every control, got 403 on each, and read a false "No routing
 * keys defined yet"). The page also reads its settings with view_organization_settings.
 *
 * The move must not cost anyone the section: it never needed view_ai_settings, which the rule
 * sections of this tab do.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

let perms = { isAdmin: false, isOrgAdmin: false, hasPermission: (_perm: string) => false };
vi.mock('@/hooks/usePermissions', () => ({ usePermissions: () => perms }));
vi.mock('@/stores/authStore', () => ({
  useAuthStore: (selector: (state: { user: { id: number; role: string } }) => unknown) =>
    selector({ user: { id: 5, role: 'user' } }),
}));
for (const name of [
  'SpamRulesSettings',
  'DetectionRulesSettings',
  'RoutingRulesSettings',
  'RoutingKeysSettings',
  'PriorityRulesSettings',
  'ReplyTemplatesSettings',
]) {
  vi.doMock(`../${name}`, () => ({ [name]: () => <div>{name}</div> }));
}

const { RulesSettings } = await import('../RulesSettings');
const { useAdvancedStore } = await import('@/features/settings/advanced');

const grant = (...granted: string[]) => ({
  isAdmin: false,
  isOrgAdmin: false,
  hasPermission: (perm: string) => granted.includes(perm),
});
const open = (section?: string) =>
  render(
    <MemoryRouter>
      <RulesSettings section={section} />
    </MemoryRouter>
  );

beforeEach(() => {
  perms = grant();
  useAdvancedStore.setState({ show: false });
});
afterEach(cleanup);

describe('Settings › Rules: Routing skills', () => {
  it('is not offered to a support agent, by a link either', () => {
    open('routing-skills');
    expect(screen.queryByText('Routing Skills')).toBeNull();
    expect(screen.queryByText('RoutingKeysSettings')).toBeNull();
    expect(screen.getByText(/Nothing to show here/)).toBeInTheDocument();
  });

  it('is offered to a moderator (manage_routing_rules) and opens from a link with Advanced off', () => {
    perms = grant('manage_routing_rules', 'view_organization_settings', 'view_ai_settings');
    open('routing-skills');
    expect(screen.getByText('Routing Skills')).toBeInTheDocument();
    expect(screen.getByText('RoutingKeysSettings')).toBeInTheDocument();
  });

  it('is not offered on manage_routing_rules alone: the page cannot read its settings', () => {
    perms = grant('manage_routing_rules', 'view_ai_settings');
    open('routing-skills');
    expect(screen.queryByText('RoutingKeysSettings')).toBeNull();
  });

  it('is offered to a global admin even without the permission flag', () => {
    perms = { isAdmin: true, isOrgAdmin: false, hasPermission: () => false };
    open('routing-skills');
    expect(screen.getByText('RoutingKeysSettings')).toBeInTheDocument();
  });

  it('without view_ai_settings it is the only section: the rule sections stay hidden', () => {
    perms = grant('manage_routing_rules', 'view_organization_settings', 'view_messages');
    useAdvancedStore.setState({ show: true });
    open();
    expect(screen.getByText('RoutingKeysSettings')).toBeInTheDocument();
    for (const label of ['Spam Rules', 'Routing Rules', 'Priority Rules', 'Reply templates']) {
      expect(screen.queryByText(label)).toBeNull();
    }
  });

  it('CONTROL: with view_ai_settings the rule sections are there next to it', () => {
    perms = grant(
      'manage_routing_rules',
      'view_organization_settings',
      'view_messages',
      'view_ai_settings'
    );
    useAdvancedStore.setState({ show: true });
    open();
    for (const label of ['Spam Rules', 'Routing Rules', 'Routing Skills', 'Priority Rules']) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
  });
});
