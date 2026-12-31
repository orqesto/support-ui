/**
 * Settings simplification (2026-11-23): in Integrations, Object Storage, Database and Custom APIs
 * sit behind "Show advanced settings". Links from banners and copy still open them:
 * #integrations/database (database banner), #integrations/custom-apis (lookup paths).
 * AI Providers moved to Settings › AI (2026-12-31).
 */
import { vi, describe, it, expect, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';

let mockUser: { id: number; role: string; organizationRole?: string } | null = null;

vi.mock('@/stores/authStore', () => ({
  useAuthStore: vi.fn((selector: (state: { user: typeof mockUser }) => unknown) => selector({ user: mockUser })),
}));
vi.mock('@/components/ui/Tabs', () => ({
  Tabs: ({ tabs, activeTab }: { tabs: Array<{ id: string; label: string }>; activeTab: string }) => (
    <nav>
      {tabs.map((tab) => (
        <span key={tab.id} data-testid={`int-tab-${tab.id}`} data-active={tab.id === activeTab}>
          {tab.label}
        </span>
      ))}
    </nav>
  ),
}));

import { useAdvancedStore } from '@/features/settings/advanced';
import { CUSTOM_APIS_SETTINGS_PATH } from '@/features/settings/components/customApi/lookupPaths';
import { ConnectedServicesSettings } from '@/features/settings/components/ConnectedServicesSettings';

const Hash = () => <span data-testid="hash">{useLocation().hash}</span>;
const FromHash = () => {
  const hash = useLocation().hash;
  return (
    <ConnectedServicesSettings section={hash.startsWith('#integrations/') ? hash.slice(14) : undefined} />
  );
};
const renderAdmin = (section?: string) => {
  mockUser = { id: 12, role: 'user', organizationRole: 'org_admin' };
  return render(
    <MemoryRouter initialEntries={[section ? `/settings#integrations/${section}` : '/settings']}>
      <FromHash />
      <Hash />
    </MemoryRouter>
  );
};

describe('Settings › Integrations with "Show advanced settings"', () => {
  beforeEach(() => {
    useAdvancedStore.setState({ show: null });
  });
  afterEach(cleanup);

  it('Advanced off: mail, tickets, chat widgets and import; no storage, database, custom APIs', () => {
    renderAdmin();
    for (const id of ['object-storage', 'database', 'custom-apis'])
      expect(screen.queryByTestId(`int-tab-${id}`)).toBeNull();
    expect(screen.getByTestId('int-tab-message-sources')).toHaveAttribute('data-active', 'true');
    expect(screen.getByTestId('int-tab-chat-widgets')).toBeInTheDocument();
  });

  it.each(['database', 'custom-apis'])('the link #integrations/%s still opens it', (id) => {
    renderAdmin(id);
    expect(screen.getByTestId(`int-tab-${id}`)).toHaveAttribute('data-active', 'true');
  });

  it('switching Advanced off on Database moves to Message Sources and the tab goes', () => {
    useAdvancedStore.setState({ show: true });
    renderAdmin('database');
    fireEvent.click(screen.getByRole('switch', { name: /show advanced settings/i }));
    expect(screen.getByTestId('hash')).toHaveTextContent('#integrations/message-sources');
    expect(screen.queryByTestId('int-tab-database')).toBeNull();
  });

  it.each([['the custom API lookup link', CUSTOM_APIS_SETTINGS_PATH]])('%s (its exported path) opens its section with Advanced off', (_name, path) => {
    const id = path.split('#integrations/')[1];
    renderAdmin(id);
    expect(screen.getByTestId(`int-tab-${id}`)).toHaveAttribute('data-active', 'true');
  });

  it('AI Providers is gone from this tab, with Advanced on too (it is under Settings › AI)', () => {
    useAdvancedStore.setState({ show: true });
    renderAdmin();
    expect(screen.queryByTestId('int-tab-ai-providers')).toBeNull();
    expect(screen.getByTestId('int-tab-database')).toBeInTheDocument();
  });

  it('switching Advanced off on Chat Widgets (still shown) keeps you there', () => {
    useAdvancedStore.setState({ show: true });
    renderAdmin('chat-widgets');
    fireEvent.click(screen.getByRole('switch', { name: /show advanced settings/i }));
    expect(screen.getByTestId('int-tab-chat-widgets')).toHaveAttribute('data-active', 'true');
    expect(screen.getByTestId('hash')).toHaveTextContent('#integrations/chat-widgets');
  });
});
