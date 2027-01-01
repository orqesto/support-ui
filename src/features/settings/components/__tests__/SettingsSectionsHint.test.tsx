/**
 * A tab that hides sections behind "Show advanced settings" names them ("Also here: ..."), so a
 * tab showing one or two sections does not read as if the rest was removed. The AI tab also says
 * when AI drafts are switched off, read-only, with the link to the switch in Settings › Replies.
 */
import { vi, describe, it, expect, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const drafts = vi.hoisted(() => ({ off: false, resolved: true }));
vi.mock('@/features/settings/hooks/useAiDraftsOff', () => ({
  useAiDraftsOff: () => ({ ...drafts, available: true }),
}));
const perms = vi.hoisted(() => ({ granted: new Set<string>() }));
vi.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({
    isAdmin: false,
    isOrgAdmin: false,
    hasPermission: (permission: string) => perms.granted.has(permission),
    hasAnyPermission: () => false,
  }),
}));
vi.mock('@/features/kb', () => ({
  ConfluenceCatalogSection: () => null,
  KnowledgeMarketsSection: () => null,
  KbAutoActionsPanel: () => null,
  useAutoActionsAvailable: () => false,
}));
// Section contents are not under test (and would call the backend): only the names are shown.
vi.mock('@/components/ui/Tabs', () => ({
  Tabs: ({ tabs }: { tabs: Array<{ id: string; label: string }> }) => (
    <nav>
      {tabs.map((tab) => (
        <span key={tab.id}>{tab.label}</span>
      ))}
    </nav>
  ),
}));

import { useAdvancedStore } from '@/features/settings/advanced';
import { AIConfigSettings } from '@/features/settings/components/AIConfigSettings';
import { SettingsSections } from '@/features/settings/components/SettingsSections';

const openTab = (tabId: string, hidden?: (id: string) => boolean, section?: string) =>
  render(
    <MemoryRouter>
      <SettingsSections tabId={tabId} hidden={hidden} section={section}>
        {() => null}
      </SettingsSections>
    </MemoryRouter>
  );

beforeEach(() => {
  drafts.off = false;
  drafts.resolved = true;
  perms.granted = new Set(['view_ai_settings']);
  useAdvancedStore.setState({ show: false });
});
afterEach(cleanup);

describe('"Also here": the sections Advanced off leaves out', () => {
  it('names them, in the tab’s order', () => {
    openTab('rules');
    expect(screen.getByTestId('settings-also-here')).toHaveTextContent(
      'Also here: Spam rules, Detection rules, Routing skills. Show advanced settings to see them.'
    );
  });

  it('one hidden section reads "it"', () => {
    openTab('replies');
    expect(screen.getByTestId('settings-also-here')).toHaveTextContent(
      'Also here: Lead qualification. Show advanced settings to see it.'
    );
  });

  it('does not name a section the person may not see', () => {
    openTab('rules', (id) => id === 'spam');
    expect(screen.getByTestId('settings-also-here')).not.toHaveTextContent('Spam rules');
    expect(screen.getByTestId('settings-also-here')).toHaveTextContent('Detection rules');
  });

  it('does not name a section a link has opened', () => {
    openTab('rules', undefined, 'spam');
    expect(screen.getByTestId('settings-also-here')).not.toHaveTextContent('Spam rules');
  });

  it('CONTROL: with Advanced on there is no hint', () => {
    useAdvancedStore.setState({ show: true });
    openTab('rules');
    expect(screen.queryByTestId('settings-also-here')).toBeNull();
  });

  it('CONTROL: a tab with no advanced section has no hint', () => {
    openTab('notifications');
    expect(screen.queryByTestId('settings-also-here')).toBeNull();
  });

  it('a tab with only advanced sections left says which, in place of an empty page', () => {
    openTab('rules', (id) => id === 'priority' || id === 'routing');
    expect(
      screen.getByText(
        'Here: Spam rules, Detection rules, Routing skills. Show advanced settings to see them.'
      )
    ).toBeInTheDocument();
  });
});

describe('Settings › AI: the "AI drafts off" line', () => {
  const openAi = () =>
    render(
      <MemoryRouter>
        <AIConfigSettings />
      </MemoryRouter>
    );

  it('is shown when drafts are off, with a link to Settings › Replies', () => {
    drafts.off = true;
    openAi();
    const notice = screen.getByTestId('ai-drafts-off-notice');
    expect(notice).toHaveTextContent('AI drafts are switched off for this workspace');
    expect(screen.getByRole('link', { name: 'Settings › Replies' })).toHaveAttribute(
      'href',
      '/settings#replies'
    );
  });

  it('CONTROL: drafts on, no line', () => {
    openAi();
    expect(screen.queryByTestId('ai-drafts-off-notice')).toBeNull();
  });

  it('is not shown before the answer is known', () => {
    drafts.off = true;
    drafts.resolved = false;
    openAi();
    expect(screen.queryByTestId('ai-drafts-off-notice')).toBeNull();
  });

  it('is not shown to someone who sees only AI providers', () => {
    drafts.off = true;
    perms.granted = new Set(['view_integrations', 'manage_integrations']);
    render(
      <MemoryRouter>
        <AIConfigSettings section="no-such" />
      </MemoryRouter>
    );
    expect(screen.queryByTestId('ai-drafts-off-notice')).toBeNull();
  });
});
