import { describe, expect, it } from 'vitest';
import {
  isApprovedRule,
  isAutoAcceptedRule,
  isLearnedRule,
  matchesFilter,
} from '../routingRuleLifecycle';

const rule = (provenance: string) =>
  ({
    id: 1,
    departmentId: 2,
    provisional: false,
    lifecycle: 'active',
    metadata: { provenance },
  }) as unknown as Parameters<typeof isLearnedRule>[0];

describe('a rule the nightly pass auto-accepted (provenance auto_accepted)', () => {
  it('is a learned rule: listed under Learned, not Manual', () => {
    const auto = rule('auto_accepted');
    expect(isAutoAcceptedRule(auto)).toBe(true);
    expect(isLearnedRule(auto)).toBe(true);
    expect(matchesFilter(auto, 'learned')).toBe(true);
    expect(matchesFilter(auto, 'manual')).toBe(false);
  });

  it('is not shown as approved by a person', () => {
    expect(isApprovedRule(rule('auto_accepted'))).toBe(false);
    expect(isApprovedRule(rule('admin_confirmed'))).toBe(true);
  });

  it('CONTROL: a rule a person added stays under Manual', () => {
    const manual = rule('admin_added');
    expect(isAutoAcceptedRule(manual)).toBe(false);
    expect(matchesFilter(manual, 'manual')).toBe(true);
    expect(matchesFilter(manual, 'learned')).toBe(false);
  });
});
