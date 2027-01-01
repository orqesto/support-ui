/**
 * Settings, as it is today, written down before the sections are regrouped: which tabs and
 * sections each permission set sees with "Show advanced settings" off and on, which section a tab
 * opens by default, and where a link to a hidden or unknown place lands.
 *
 * The snapshot is the record. A PR that moves a section changes it on purpose, and that diff is
 * what a reviewer reads; a PR that only reorganises the code must leave it untouched.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';

type MockUser = {
  id: number;
  role: 'admin' | 'user';
  organizationRole?: string;
  organizationId: number;
  permissionOverrides?: { added?: string[]; removed?: string[] };
} | null;

let mockUser: MockUser = null;
const capability = { roleDefaults: true, autoActions: true };

vi.mock('@/stores/authStore', () => ({
  useAuthStore: vi.fn(
    (selector: (state: { user: MockUser; selectedOrganizationId: number | null }) => unknown) =>
      selector({ user: mockUser, selectedOrganizationId: null })
  ),
}));
// The page's own tab bar renders its content; a tab's section strip does not, so no section
// component (and none of its requests) runs: only what is offered is read.
vi.mock('@/components/ui/Tabs', () => ({
  Tabs: ({
    tabs,
    activeTab,
    variant,
    children,
  }: {
    tabs: Array<{ id: string; label: string }>;
    activeTab: string;
    variant?: 'default' | 'simple';
    children?: ReactNode;
  }) => (
    <div>
      <nav data-testid={variant === 'simple' ? 'section-tabs' : 'page-tabs'} data-active={activeTab}>
        {tabs.map((tab) => (
          <span key={tab.id} data-id={tab.id}>
            {tab.label}
          </span>
        ))}
      </nav>
      {variant === 'simple' ? null : children}
    </div>
  ),
}));
vi.mock('@/features/kb', () => ({
  ConfluenceCatalogSection: () => null,
  KbAutoActionsPanel: () => null,
  KnowledgeMarketsSection: () => null,
  useAutoActionsAvailable: (allowed: boolean) => allowed && capability.autoActions,
}));
vi.mock('@/lib/api-client', () => ({
  apiClient: {
    get: vi.fn(() => Promise.resolve({ data: { data: { plan: { features: {} } } } })),
  },
}));
vi.mock('@/hooks/useBackendVersion', () => ({ useBackendVersion: () => ({ data: undefined }) }));
vi.mock('@/features/settings/services/notificationRoleDefaultsShared', () => ({
  loadRoleDefaults: vi.fn(() => Promise.resolve(capability.roleDefaults ? {} : null)),
}));
// Pages without sections, and the card pinned above the AI tab's sections.
vi.mock('@/features/settings/components/ProfileSettings', () => ({ ProfileSettings: () => null }));
vi.mock('@/features/settings/components/NotificationPreferencesSettings', () => ({
  NotificationPreferencesSettings: () => null,
}));
vi.mock('@/features/settings/components/TeamsSettings', () => ({ TeamsSettings: () => null }));
vi.mock('@/features/settings/components/SlackNotificationsSettings', () => ({
  SlackNotificationsSettings: () => null,
}));
vi.mock('@/features/settings/components/SSOConfigSettings', () => ({
  SSOConfigSettings: () => null,
}));
vi.mock('@/features/settings/components/SCIMConfigSettings', () => ({
  SCIMConfigSettings: () => null,
}));
vi.mock('@/features/settings/components/AiDraftsOffNotice', () => ({
  AiDraftsOffNotice: () => null,
}));
vi.mock('@/features/settings/components/AiDraftsSettings', () => ({
  AiDraftsSettings: () => null,
}));

import { useAdvancedStore } from '@/features/settings/advanced';
import { SettingsPage } from '@/pages/SettingsPage';
import { Permission } from '@/types/roles';

const member = (
  organizationRole: string | undefined,
  overrides?: { added?: string[]; removed?: string[] }
): MockUser => ({
  id: 7,
  role: 'user',
  organizationRole,
  organizationId: 1,
  permissionOverrides: overrides,
});

/** Roles as they are by default, then the overrides that change what Settings offers. */
const PEOPLE: Array<[string, MockUser]> = [
  ['global admin', { id: 1, role: 'admin', organizationRole: 'org_admin', organizationId: 1 }],
  ['workspace admin', member('org_admin')],
  ['moderator', member('moderator')],
  ['support', member('support')],
  ['associate', member('associate')],
  ['member with no workspace role', member(undefined)],
  [
    'moderator without view_ai_settings',
    member('moderator', { removed: [Permission.VIEW_AI_SETTINGS] }),
  ],
  [
    'moderator without manage_routing_rules',
    member('moderator', { removed: [Permission.MANAGE_ROUTING_RULES] }),
  ],
  [
    'moderator without manage_integrations',
    member('moderator', { removed: [Permission.MANAGE_INTEGRATIONS] }),
  ],
  ['moderator without view_messages', member('moderator', { removed: [Permission.VIEW_MESSAGES] })],
  ['support with view_ai_settings', member('support', { added: [Permission.VIEW_AI_SETTINGS] })],
];

const ids = (nav: HTMLElement) =>
  [...nav.querySelectorAll('span')].map((item) => item.getAttribute('data-id') ?? '');

/** What one address shows: the page's tabs, the open tab, its sections and the open section. */
const open = async (address: string) => {
  const view = render(
    <MemoryRouter initialEntries={[address]}>
      <SettingsPage />
    </MemoryRouter>
  );
  // The role-defaults probe answers after the first paint.
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  const page = screen.getByTestId('page-tabs');
  const strip = screen.queryByTestId('section-tabs');
  const seen = {
    tabs: ids(page),
    tab: page.getAttribute('data-active') ?? '',
    sections: strip ? ids(strip) : [],
    section: strip?.getAttribute('data-active') ?? '',
  };
  view.unmount();
  return seen;
};

/** One line per tab: `tab: section*, section …` with `*` on the section it opens. */
const describeSettings = async () => {
  const first = await open('/settings');
  const lines = [`tabs: ${first.tabs.join(', ')}`];
  for (const tab of first.tabs) {
    const seen = await open(`/settings#${tab}`);
    if (seen.sections.length === 0) continue;
    const marked = seen.sections.map((id) => (id === seen.section ? `${id}*` : id));
    lines.push(`${tab}: ${marked.join(', ')}`);
  }
  return lines.join('\n');
};

const landing = async (address: string) => {
  const seen = await open(address);
  return seen.section ? `${seen.tab}/${seen.section}` : seen.tab;
};

beforeEach(() => {
  capability.roleDefaults = true;
  capability.autoActions = true;
});
afterEach(() => {
  cleanup();
  mockUser = null;
  useAdvancedStore.setState({ show: null });
});

describe('Settings as it is: tabs and sections per permission set', () => {
  for (const [name, user] of PEOPLE) {
    for (const advanced of [false, true]) {
      it(`${name}, advanced ${advanced ? 'on' : 'off'}`, async () => {
        mockUser = user;
        useAdvancedStore.setState({ show: advanced });
        expect(await describeSettings()).toMatchSnapshot();
      });
    }
  }

  it('a global admin who never chose has Advanced on; everyone else has it off', async () => {
    mockUser = PEOPLE[0][1];
    expect((await open('/settings#sign-in')).sections).toContain('sso');
    mockUser = PEOPLE[1][1];
    expect((await open('/settings#sign-in')).sections).not.toContain('sso');
  });
});

describe('Settings as it is: what depends on the backend', () => {
  it('without role defaults the workspace admin has no "Defaults by role"', async () => {
    mockUser = member('org_admin');
    useAdvancedStore.setState({ show: true });
    expect((await open('/settings#notifications')).sections).toContain('notification-roles');
    capability.roleDefaults = false;
    expect((await open('/settings#notifications')).sections).not.toContain('notification-roles');
  });

  it('without automatic actions the workspace admin has no "Automatic actions"', async () => {
    mockUser = member('org_admin');
    useAdvancedStore.setState({ show: true });
    expect((await open('/settings#ai')).sections).toContain('automatic-actions');
    capability.autoActions = false;
    expect((await open('/settings#ai')).sections).not.toContain('automatic-actions');
  });
});

describe('Settings as it is: where a link lands', () => {
  const LINKS = [
    // An advanced section opens from a link with Advanced off.
    '/settings#rules/spam',
    '/settings#integrations/ai-providers',
    '/settings#organization/ai-usage',
    '/settings#ai',
    '/settings#ai/prompts',
    '/settings#organization/routing-skills',
    '/settings#ai/learning-trust',
    '/settings#sign-in/sso',
    // Addresses from before a section moved.
    '/settings#sso',
    '/settings?tab=scim',
    '/settings#organization/security',
    '/settings#organization/notification-roles',
    '/settings#rules/routing-skills',
    '/settings#ai/auto-reply',
    '/settings#ai/bot-texts',
    '/settings#ai/lead-qualification',
    '/settings#rules/templates',
    '/settings#replies',
    // The forms other pages and the backend use.
    '/settings?tab=notifications',
    '/settings?tab=notifications&slack=connected',
    '/settings?tab=teams',
    '/settings?focus=12#ai/learning',
    '/settings#integrations/chat-widgets?widget=3&chat=9',
    '/settings#integrations',
    '/settings#ai',
    '/settings#rules',
    '/settings#organization',
    // No such place.
    '/settings?tab=billing',
    '/settings#bogus/whatever',
    '/settings#ai/no-such-section',
    '/settings#organization/no-such-section',
    '/settings#rules/no-such-section',
    '/settings#integrations/no-such-section',
    '/settings#system/deleted',
  ];

  for (const [name, user] of [PEOPLE[1], PEOPLE[2], PEOPLE[3]] as Array<[string, MockUser]>) {
    it(`${name}, advanced off`, async () => {
      mockUser = user;
      useAdvancedStore.setState({ show: false });
      const lines: string[] = [];
      for (const link of LINKS) lines.push(`${link} -> ${await landing(link)}`);
      expect(lines.join('\n')).toMatchSnapshot();
    });
  }

  it('a moderator linked to a section only an admin sees', async () => {
    mockUser = member('moderator');
    useAdvancedStore.setState({ show: false });
    const lines: string[] = [];
    for (const link of [
      '/settings#organization/security',
      '/settings#organization/ai-usage',
      '/settings#ai/learning-trust',
      '/settings#teams',
      '/settings#notifications',
    ]) {
      lines.push(`${link} -> ${await landing(link)}`);
    }
    expect(lines.join('\n')).toMatchSnapshot();
  });

  it('the plan emails’ address, /settings?tab=billing, opens the Subscription page', async () => {
    mockUser = member('org_admin');
    const Where = () => <span data-testid="where">{useLocation().pathname}</span>;
    render(
      <MemoryRouter initialEntries={['/settings?tab=billing']}>
        <Routes>
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>
    );
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/subscription'));
  });

  it('CONTROL: another ?tab= stays in Settings', async () => {
    mockUser = member('org_admin');
    expect(await landing('/settings?tab=ai')).toContain('ai/');
  });
});
