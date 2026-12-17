/** The two audit entries the AI team and category pick writes. Invented ids and names. */
import { describe, expect, it } from 'vitest';
import { activityKindOf, auditEntryLabel, type RerouteNames } from '../messageActivityTimeline';

const details = {
  from: { departmentId: 1, categoryId: 10 },
  to: { departmentId: 2, categoryId: 20 },
  reason: 'ai_reanalyse',
  method: 'ai',
  source: 'reanalyse',
  model: 'm',
};
const names: RerouteNames = {
  team: (id) => ({ 1: 'Billing', 2: 'Sales' })[id],
  category: (id) => ({ 10: 'Invoices', 20: 'Quotes' })[id],
};

describe('message.ai_reroute', () => {
  it('shows from and to with team and category names', () => {
    expect(auditEntryLabel('message.ai_reroute', details, names)).toBe(
      'Team/category re-decided by AI: Billing / Invoices → Sales / Quotes'
    );
  });

  it('says only what changed and never prints an id when a name is unknown', () => {
    const same = { ...details, to: { departmentId: 1, categoryId: 20 }, method: 'rules' };
    expect(auditEntryLabel('message.ai_reroute', same, names)).toBe(
      'Team/category re-decided by the current rules: Billing / Invoices → Billing / Quotes'
    );
    const label = auditEntryLabel('message.ai_reroute', details, undefined);
    expect(label).toBe('Team/category re-decided by AI: a team / no category → a team / no category');
    expect(label).not.toMatch(/\d/);
  });

  it('falls back to the plain label with no details', () => {
    expect(auditEntryLabel('message.ai_reroute', null)).toBe('Team/category re-decided');
  });

  it('kind is the AI dot', () => {
    expect(activityKindOf('message.ai_reroute')).toBe('ai');
  });
});

describe('message.reanalyse_requested', () => {
  it('is labelled', () => {
    expect(auditEntryLabel('message.reanalyse_requested', null)).toBe('Reanalyse requested');
  });
});
