/**
 * The AI tab with "Show advanced settings": Automatic actions, Learning Trust and (since
 * 2026-12-31) AI Prompts sit behind it; a link still opens them. AI Providers and the AI budget
 * joined the tab the same day.
 */
import { vi, describe, it, expect, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';

let mockUser: { id: number; role: string; organizationRole?: string } | null = null;

vi.mock('@/stores/authStore', () => ({
  useAuthStore: vi.fn((selector: (state: { user: typeof mockUser }) => unknown) =>
    selector({ user: mockUser })
  ),
}));
vi.mock('@/features/kb', () => ({
  ConfluenceCatalogSection: () => null,
  KnowledgeMarketsSection: () => null,
  KbAutoActionsPanel: () => null,
  useAutoActionsAvailable: () => true,
}));
vi.mock('@/lib/api-client', () => ({
  apiClient: { get: vi.fn(() => Promise.resolve({ data: { data: { plan: { features: {} } } } })) },
}));
vi.mock('@/hooks/useBackendVersion', () => ({ useBackendVersion: () => ({ data: undefined }) }));
vi.mock('../AiDraftsOffNotice', () => ({ AiDraftsOffNotice: () => null }));
vi.mock('@/components/ui/Tabs', () => ({
  Tabs: ({
    tabs,
    activeTab,
  }: {
    tabs: Array<{ id: string; label: string }>;
    activeTab: string;
  }) => (
    <nav>
      {tabs.map((tab) => (
        <span key={tab.id} data-testid={`ai-tab-${tab.id}`} data-active={tab.id === activeTab}>
          {tab.label}
        </span>
      ))}
    </nav>
  ),
}));

import { useAdvancedStore } from '@/features/settings/advanced';
import { AUTO_ACTIONS_HREF } from '@/features/kb/shell';
import { AIConfigSettings } from '@/features/settings/components/AIConfigSettings';

const tabIds = () =>
  screen
    .queryAllByTestId(/^ai-tab-/)
    .map((tab) => tab.getAttribute('data-testid')?.replace('ai-tab-', ''));
const Hash = () => <span data-testid="hash">{useLocation().hash}</span>;
/** As SettingsPage does: the section comes from the URL hash (#ai/<section>). */
const FromHash = () => {
  const hash = useLocation().hash;
  return <AIConfigSettings section={hash.startsWith('#ai/') ? hash.slice(4) : undefined} />;
};
const renderAdmin = (section?: string) => {
  mockUser = { id: 11, role: 'user', organizationRole: 'org_admin' };
  return render(
    <MemoryRouter initialEntries={[section ? `/settings#ai/${section}` : '/settings']}>
      <FromHash />
      <Hash />
    </MemoryRouter>
  );
};

describe('Settings › AI with "Show advanced settings"', () => {
  beforeEach(() => {
    useAdvancedStore.setState({ show: null });
  });
  afterEach(cleanup);

  it('Advanced off: learning, documentation, AI providers and the AI budget, opening on learning', () => {
    renderAdmin();
    expect(tabIds()).toEqual(['learning', 'documentation', 'ai-providers', 'ai-usage']);
    expect(screen.getByTestId('ai-tab-learning')).toHaveAttribute('data-active', 'true');
  });

  it('Advanced on: automatic actions, learning trust and AI prompts follow, prompts last', () => {
    useAdvancedStore.setState({ show: true });
    renderAdmin();
    expect(tabIds()).toEqual([
      'learning',
      'documentation',
      'ai-providers',
      'ai-usage',
      'automatic-actions',
      'learning-trust',
      'prompts',
    ]);
  });

  it('a link opens AI prompts with Advanced off (#ai/prompts)', () => {
    renderAdmin('prompts');
    expect(screen.getByTestId('ai-tab-prompts')).toHaveAttribute('data-active', 'true');
  });

  it('links into hidden sections still open them (#ai/learning-trust, #ai/automatic-actions)', () => {
    renderAdmin('learning-trust');
    expect(screen.getByTestId('ai-tab-learning-trust')).toHaveAttribute('data-active', 'true');
    cleanup();
    renderAdmin('automatic-actions');
    expect(screen.getByTestId('ai-tab-automatic-actions')).toHaveAttribute('data-active', 'true');
  });

  it('switching Advanced off on Learning Trust moves off it and rewrites the link', () => {
    useAdvancedStore.setState({ show: true });
    renderAdmin('learning-trust');
    fireEvent.click(screen.getByRole('switch', { name: /show advanced settings/i }));
    expect(screen.getByTestId('hash').textContent).toBe('#ai/learning');
    expect(screen.queryByTestId('ai-tab-learning-trust')).toBeNull();
  });

  it('the automatic-actions link (its exported path) opens it with Advanced off', () => {
    renderAdmin(AUTO_ACTIONS_HREF.split('#ai/')[1]);
    expect(screen.getByTestId('ai-tab-automatic-actions')).toHaveAttribute('data-active', 'true');
  });

  it('switching Advanced off on Documentation (still shown) keeps you there', () => {
    useAdvancedStore.setState({ show: true });
    renderAdmin('documentation');
    fireEvent.click(screen.getByRole('switch', { name: /show advanced settings/i }));
    expect(screen.getByTestId('ai-tab-documentation')).toHaveAttribute('data-active', 'true');
  });
});
