/**
 * Settings › AI: the two sections that joined it on 2026-12-31 keep the rule each had in its old
 * tab.
 * - AI Providers (from Integrations): VIEW_INTEGRATIONS and MANAGE_INTEGRATIONS. The provider
 *   cost-rates card is switched ON here; it is opt-in so the onboarding wizard, which renders the
 *   same page, stays free of it. Dropping the flag would hide the only input for these rates with
 *   every card test still green.
 * - AI usage (from Workspace): all money, so workspace and platform admins only.
 */
import { vi, describe, it, expect, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const perms = vi.hoisted(() => ({
  isAdmin: false,
  isOrgAdmin: false,
  granted: new Set<string>(),
}));
vi.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({
    isAdmin: perms.isAdmin,
    isOrgAdmin: perms.isOrgAdmin,
    hasPermission: (permission: string) => perms.granted.has(permission),
    hasAnyPermission: (list: string[]) => list.some((permission) => perms.granted.has(permission)),
  }),
}));
vi.mock('@/features/kb', () => ({
  ConfluenceCatalogSection: () => null,
  KnowledgeMarketsSection: () => null,
  KbAutoActionsPanel: () => null,
  useAutoActionsAvailable: () => false,
}));
const aiProvidersProps = vi.fn();
vi.mock('../AIProvidersSettings', () => ({
  AIProvidersSettings: (props: Record<string, unknown>) => {
    aiProvidersProps(props);
    return <div data-testid="providers-content" />;
  },
}));
vi.mock('../WorkspaceAiUsage', () => ({
  WorkspaceAiUsage: () => <div data-testid="usage-content" />,
}));
vi.mock('../DocumentationSettings', () => ({
  DocumentationSettings: () => <div data-testid="documentation-content" />,
}));
vi.mock('../PromptsSettings', () => ({ PromptsSettings: () => null }));
vi.mock('../AiDraftsOffNotice', () => ({ AiDraftsOffNotice: () => null }));
vi.mock('@/components/ui/Tabs', () => ({
  Tabs: ({
    tabs,
    children,
  }: {
    tabs: Array<{ id: string; label: string }>;
    children?: React.ReactNode;
  }) => (
    <div>
      <nav data-testid="sections">
        {tabs.map((tab) => (
          <span key={tab.id} data-id={tab.id}>
            {tab.label}
          </span>
        ))}
      </nav>
      {children}
    </div>
  ),
}));

import { useAdvancedStore } from '@/features/settings/advanced';
import { AIConfigSettings } from '@/features/settings/components/AIConfigSettings';

const open = (section?: string) =>
  render(
    <MemoryRouter>
      <AIConfigSettings section={section} />
    </MemoryRouter>
  );
const sectionIds = () =>
  [...(screen.queryByTestId('sections')?.querySelectorAll('span') ?? [])].map((item) =>
    item.getAttribute('data-id')
  );

beforeEach(() => {
  vi.clearAllMocks();
  perms.isAdmin = false;
  perms.isOrgAdmin = false;
  perms.granted = new Set();
  useAdvancedStore.setState({ show: false });
});
afterEach(cleanup);

describe('Settings › AI › AI Providers', () => {
  it('opens for someone who manages integrations, with the cost-rates card', () => {
    perms.granted = new Set(['view_integrations', 'manage_integrations']);
    open('ai-providers');
    expect(screen.getByTestId('providers-content')).toBeInTheDocument();
    expect(aiProvidersProps.mock.calls.at(-1)?.[0]).toMatchObject({ showCostRates: true });
  });

  it('with only that, it is the one section: no AI sections without VIEW_AI_SETTINGS', () => {
    perms.granted = new Set(['view_integrations', 'manage_integrations']);
    open();
    expect(sectionIds()).toEqual(['ai-providers']);
  });

  it('is not offered without MANAGE_INTEGRATIONS, by a link either', () => {
    perms.granted = new Set(['view_ai_settings', 'view_integrations']);
    open('ai-providers');
    expect(sectionIds()).toEqual(['documentation']);
    expect(screen.queryByTestId('providers-content')).toBeNull();
  });

  it('is not offered to someone who may not see integrations at all', () => {
    perms.granted = new Set(['view_ai_settings', 'manage_integrations']);
    open('ai-providers');
    expect(screen.queryByTestId('providers-content')).toBeNull();
  });
});

describe('Settings › AI › AI usage', () => {
  it('is offered to a workspace admin', () => {
    perms.isOrgAdmin = true;
    perms.granted = new Set(['view_organization_settings']);
    open('ai-usage');
    expect(screen.getByTestId('usage-content')).toBeInTheDocument();
  });

  it('is not offered to an agent, and a link falls back to another section', () => {
    perms.granted = new Set(['view_ai_settings', 'view_organization_settings']);
    open('ai-usage');
    expect(sectionIds()).toEqual(['documentation']);
    expect(screen.queryByTestId('usage-content')).toBeNull();
    expect(screen.getByTestId('documentation-content')).toBeInTheDocument();
  });
});
