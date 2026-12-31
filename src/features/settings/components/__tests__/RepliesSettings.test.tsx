/**
 * Settings › Replies (2026-12-31): automatic replies, bot texts and lead qualification from the AI
 * tab, reply templates from Rules, under the one "AI drafts off" switch. Each section keeps the
 * rule it had: bot texts for whoever holds MANAGE_AI_PROMPTS (the backend refuses everyone else),
 * templates for whoever reads messages, lead qualification behind "Show advanced settings".
 */
import { vi, describe, it, expect, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';

const perms = vi.hoisted(() => ({ granted: new Set<string>() }));
vi.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({
    isAdmin: false,
    isOrgAdmin: false,
    hasPermission: (permission: string) => perms.granted.has(permission),
  }),
}));
vi.mock('@/stores/authStore', () => ({
  useAuthStore: (selector: (state: { user: { id: number; role: string } }) => unknown) =>
    selector({ user: { id: 9, role: 'user' } }),
}));
vi.mock('../AiDraftsSettings', () => ({
  AiDraftsSettings: () => <div data-testid="ai-drafts-switch" />,
}));
vi.mock('../AutoReplyConfiguration', () => ({
  AutoReplyConfiguration: () => <div data-testid="auto-reply-content" />,
}));
vi.mock('../BotTextsSection', () => ({
  BotTextsSection: () => <div data-testid="bot-texts-content" />,
}));
vi.mock('../ReplyTemplatesSettings', () => ({
  ReplyTemplatesSettings: () => <div data-testid="templates-content" />,
}));
vi.mock('../LeadQualificationGate', () => ({
  LeadQualificationGate: () => <div data-testid="lead-content" />,
}));
vi.mock('@/components/ui/Tabs', () => ({
  Tabs: ({
    tabs,
    activeTab,
    children,
  }: {
    tabs: Array<{ id: string; label: string }>;
    activeTab: string;
    children?: React.ReactNode;
  }) => (
    <div>
      <nav data-active={activeTab} data-testid="sections">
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
import { RepliesSettings } from '@/features/settings/components/RepliesSettings';

const Hash = () => <span data-testid="hash">{useLocation().hash}</span>;
const open = (section?: string) =>
  render(
    <MemoryRouter>
      <RepliesSettings section={section} />
      <Hash />
    </MemoryRouter>
  );
const sectionIds = () =>
  [...screen.getByTestId('sections').querySelectorAll('span')].map((item) =>
    item.getAttribute('data-id')
  );

beforeEach(() => {
  perms.granted = new Set(['view_ai_settings', 'manage_ai_prompts', 'view_messages']);
  useAdvancedStore.setState({ show: false });
});
afterEach(cleanup);

describe('Settings › Replies', () => {
  it('Advanced off: automatic replies, bot texts and templates, opening on automatic replies', () => {
    open();
    expect(sectionIds()).toEqual(['auto-reply', 'bot-texts', 'templates']);
    expect(screen.getByTestId('auto-reply-content')).toBeInTheDocument();
  });

  it('Advanced on: lead qualification is there too, last', () => {
    useAdvancedStore.setState({ show: true });
    open();
    expect(sectionIds()).toEqual(['auto-reply', 'bot-texts', 'templates', 'lead-qualification']);
  });

  it('a link opens lead qualification with Advanced off', () => {
    open('lead-qualification');
    expect(screen.getByTestId('lead-content')).toBeInTheDocument();
  });

  it('switching Advanced off on lead qualification goes to automatic replies', () => {
    useAdvancedStore.setState({ show: true });
    open('lead-qualification');
    fireEvent.click(screen.getByRole('switch', { name: /show advanced settings/i }));
    expect(screen.getByTestId('auto-reply-content')).toBeInTheDocument();
    expect(screen.getByTestId('hash')).toHaveTextContent('#replies/auto-reply');
  });

  it('the "AI drafts off" switch sits above whatever section is open', () => {
    open('templates');
    expect(screen.getByTestId('ai-drafts-switch')).toBeInTheDocument();
    expect(screen.getByTestId('templates-content')).toBeInTheDocument();
  });

  it('bot texts is hidden without MANAGE_AI_PROMPTS, by a link either (the others stay)', () => {
    perms.granted.delete('manage_ai_prompts');
    open('bot-texts');
    expect(sectionIds()).toEqual(['auto-reply', 'templates']);
    expect(screen.queryByTestId('bot-texts-content')).toBeNull();
    expect(screen.getByTestId('auto-reply-content')).toBeInTheDocument();
  });

  it('CONTROL: with MANAGE_AI_PROMPTS the same link opens bot texts', () => {
    open('bot-texts');
    expect(screen.getByTestId('bot-texts-content')).toBeInTheDocument();
  });

  it('templates is hidden without VIEW_MESSAGES', () => {
    perms.granted.delete('view_messages');
    open();
    expect(sectionIds()).toEqual(['auto-reply', 'bot-texts']);
  });
});
