/**
 * Settings → AI: the "Bot texts" tab is for whoever holds MANAGE_AI_PROMPTS (the backend refuses
 * everyone else); without it the tab is not offered.
 */
import { vi, describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const perms = vi.hoisted(() => ({ aiPrompts: true }));

vi.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({
    isOrgAdmin: false,
    hasAnyPermission: () => false,
    hasPermission: (permission: string) => permission === 'manage_ai_prompts' && perms.aiPrompts,
  }),
}));
vi.mock('@/features/kb', () => ({
  ConfluenceCatalogSection: () => null,
  KbAutoActionsPanel: () => null,
  useAutoActionsAvailable: () => false,
}));
vi.mock('@/lib/api-client', () => ({
  apiClient: { get: vi.fn(() => Promise.resolve({ data: { data: { plan: { features: {} } } } })) },
}));
vi.mock('@/hooks/useBackendVersion', () => ({ useBackendVersion: () => ({ data: undefined }) }));
vi.mock('../AiDraftsSettings', () => ({ AiDraftsSettings: () => null }));
vi.mock('@/components/ui/Tabs', () => ({
  Tabs: ({ tabs }: { tabs: Array<{ id: string; label: string }> }) => (
    <nav>
      {tabs.map((tab) => (
        <span key={tab.id} data-testid={`ai-tab-${tab.id}`}>
          {tab.label}
        </span>
      ))}
    </nav>
  ),
}));

import { AIConfigSettings } from '@/features/settings/components/AIConfigSettings';

afterEach(cleanup);

const renderTabs = () =>
  render(
    <MemoryRouter>
      <AIConfigSettings />
    </MemoryRouter>
  );

describe('Settings › AI "Bot texts" tab', () => {
  it('is shown with MANAGE_AI_PROMPTS', () => {
    perms.aiPrompts = true;
    renderTabs();
    expect(screen.getByTestId('ai-tab-bot-texts').textContent).toBe('Bot texts');
  });

  it('is hidden without MANAGE_AI_PROMPTS (the other tabs stay)', () => {
    perms.aiPrompts = false;
    renderTabs();
    expect(screen.queryByTestId('ai-tab-bot-texts')).toBeNull();
    expect(screen.getByTestId('ai-tab-prompts')).toBeTruthy();
  });
});
