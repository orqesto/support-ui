/**
 * A team page's "Edit these rules in Settings" link opens the rule list filtered to that team
 * (`/settings?team=5#rules/spam`): the team's own rules and the workspace-wide ones, as the list's
 * own team filter shows them. Without the link the list starts as before.
 */
import { vi, describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import type { SpamRule } from '@/services/settings.service';
import { teamFilterPath } from '@/lib/teamFilterLink';

const service = vi.hoisted(() => ({ rules: [] as unknown[] }));
vi.mock('@/services/settings.service', () => ({
  settingsService: {
    getSpamRules: () => Promise.resolve(service.rules),
    createSpamRule: () => Promise.resolve({}),
    updateSpamRule: () => Promise.resolve({}),
    deleteSpamRule: () => Promise.resolve(undefined),
  },
}));
vi.mock('@/hooks/usePermissions', () => ({ usePermissions: () => ({ isAdmin: true }) }));
vi.mock('../FeatureSuggestions', () => ({ FeatureSuggestions: () => null }));
vi.mock('@/components/admin/DepartmentBadge', () => ({ default: () => null }));
const TEAMS = [
  { id: 5, name: 'Repairs', slug: 'repairs', active: true },
  { id: 6, name: 'Sales', slug: 'sales', active: true },
];
vi.mock('@/hooks/useDepartments', () => ({
  useDepartments: () => ({ data: TEAMS, teamsEnabled: true }),
  useDepartmentById: () => undefined,
}));

import { SpamRulesSettings } from '@/features/settings/components/SpamRulesSettings';

const rule = (id: number, description: string, departmentId: number | null): SpamRule => ({
  id,
  organizationId: 1,
  name: `rule_${id}`,
  description,
  pattern: `pattern ${id}`,
  exampleText: null,
  category: 'spam',
  matchField: 'content',
  severity: 10,
  active: true,
  departmentId,
  createdAt: '2026-10-07T00:00:00Z',
  updatedAt: '2026-10-07T00:00:00Z',
});
const RULES = [
  rule(1, 'Repairs own rule', 5),
  rule(2, 'Sales own rule', 6),
  rule(3, 'Workspace rule', null),
];

// The list renders a rule once per layout (wide and narrow), so count rather than get.
const shown = (text: string): boolean => screen.queryAllByText(text).length > 0;

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});

describe('a rule list opened from a team page', () => {
  it('starts filtered to that team: its own rules and the workspace-wide ones', async () => {
    service.rules = RULES;
    window.history.replaceState(null, '', teamFilterPath('/settings#rules/spam', 5));
    render(<SpamRulesSettings />);
    expect((await screen.findAllByText('Repairs own rule')).length).toBeGreaterThan(0);
    expect(shown('Workspace rule')).toBe(true);
    expect(shown('Sales own rule')).toBe(false);
  });

  it('CONTROL: without the link every rule is listed', async () => {
    service.rules = RULES;
    window.history.replaceState(null, '', '/settings#rules/spam');
    render(<SpamRulesSettings />);
    expect((await screen.findAllByText('Repairs own rule')).length).toBeGreaterThan(0);
    expect(shown('Sales own rule')).toBe(true);
    expect(shown('Workspace rule')).toBe(true);
  });
});
