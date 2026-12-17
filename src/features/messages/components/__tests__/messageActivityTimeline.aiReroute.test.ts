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

  it('says how it was decided', () => {
    const same = { ...details, to: { departmentId: 1, categoryId: 20 }, method: 'rules' };
    expect(auditEntryLabel('message.ai_reroute', same, names)).toBe(
      'Team/category re-decided by the current rules: Billing / Invoices → Billing / Quotes'
    );
  });

  it('a null id is "no category"; an unresolved name is "a category" — never an id', () => {
    const nullCat = { ...details, from: { departmentId: 1, categoryId: null } };
    expect(auditEntryLabel('message.ai_reroute', nullCat, names)).toBe(
      'Team/category re-decided by AI: Billing / no category → Sales / Quotes'
    );
    const label = auditEntryLabel('message.ai_reroute', details, undefined);
    expect(label).toBe('Team/category re-decided by AI: a team / a category → a team / a category');
    expect(label).not.toMatch(/\d/);
    const noTeam = { ...details, from: { departmentId: null, categoryId: null } };
    expect(auditEntryLabel('message.ai_reroute', noTeam, names)).toMatch(
      /: no team \/ no category →/
    );
  });

  it('prefers names carried in the details over the lookup', () => {
    const carried = {
      ...details,
      from: {
        departmentId: 1,
        categoryId: 10,
        departmentName: 'Old Team',
        categoryName: 'Old Cat',
      },
      to: { departmentId: 2, categoryId: 20, departmentName: 'New Team' },
    };
    expect(auditEntryLabel('message.ai_reroute', carried, names)).toBe(
      'Team/category re-decided by AI: Old Team / Old Cat → New Team / Quotes'
    );
    expect(auditEntryLabel('message.ai_reroute', carried, undefined)).toBe(
      'Team/category re-decided by AI: Old Team / Old Cat → New Team / a category'
    );
  });

  it('reads the backend writer’s exact shape: method words, pickMethod beside it, names carried (null = none)', () => {
    // As the backend writes it for a new-mail pick that moved the thread and found no category.
    const written = {
      from: { departmentId: 1, departmentName: 'Front Desk', categoryId: 10, categoryName: 'Old' },
      to: { departmentId: 2, departmentName: 'Billing Desk', categoryId: null, categoryName: null },
      reason: 'ai_pick',
      method: 'ai',
      pickMethod: 'llm',
      source: 'new_mail',
      model: 'm',
    };
    expect(auditEntryLabel('message.ai_reroute', written, names)).toBe(
      'Team/category re-decided by AI: Front Desk / Old → Billing Desk / no category'
    );
    const kept = { ...written, method: 'keep', pickMethod: 'embedding' };
    expect(auditEntryLabel('message.ai_reroute', kept, names)).toBe(
      'Team/category re-decided: Front Desk / Old → Billing Desk / no category'
    );
    const router = { ...written, reason: 'ai_reanalyse', method: 'router' };
    expect(auditEntryLabel('message.ai_reroute', router, names)).toMatch(
      /^Team\/category re-decided by similarity to earlier threads: /
    );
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
