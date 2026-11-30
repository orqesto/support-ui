/**
 * The Activity lines of one automatic email per incoming email (BE 2026-11-30): a keyword rule's
 * reply held back because the email's receipt confirmation went, and the AI team choice's move.
 */
import { describe, expect, it } from 'vitest';
import { auditEntryLabel } from '../messageActivityTimeline';

describe('messageActivityTimeline — one automatic email per incoming email (BE 2026-11-30)', () => {
  const SENT =
    'The receipt confirmation already went to the customer for this email, so the rule reply was not sent as a second automatic email.';

  it("a rule reply held back because the email's confirmation went: the backend's own sentence", () => {
    expect(
      auditEntryLabel('message.auto_reply_withheld', {
        reason: 'acknowledgment_already_sent',
        ruleIds: [1],
        ruleNames: ['Refunds'],
        detail: SENT,
      })
    ).toBe(`Keyword rule "Refunds" matched but its reply did not go out. ${SENT}`);
  });

  it('without a sentence (an older record): plain words, never the code', () => {
    const line = auditEntryLabel('message.auto_reply_withheld', {
      reason: 'acknowledgment_in_flight',
      ruleIds: [1],
      ruleNames: ['Refunds'],
    });
    expect(line).toBe(
      'Keyword rule "Refunds" matched but its reply did not go out: the receipt confirmation was still being sent'
    );
    expect(line).not.toContain('acknowledgment_');
  });

  it('the AI team choice moved the thread: "Routed to <team> by AI"', () => {
    expect(
      auditEntryLabel('message.auto_route', {
        reason: 'ai_team_choice',
        newDeptId: 7,
        newDeptName: 'Sales',
        confidence: 0.9,
      })
    ).toBe('Routed to Sales by AI — the routing rules could not place this email');
    // An entry from before the team's name was written.
    expect(auditEntryLabel('message.auto_route', { reason: 'ai_team_choice', newDeptId: 7 })).toBe(
      'Routed to a team by AI — the routing rules could not place this email'
    );
    // An empty name is no name.
    expect(
      auditEntryLabel('message.auto_route', { reason: 'ai_team_choice', newDeptName: ' ' })
    ).toBe('Routed to a team by AI — the routing rules could not place this email');
    // CONTROL: any other automatic route keeps its label.
    expect(auditEntryLabel('message.auto_route', { reason: 'follow_up_promote' })).toBe(
      'Routed automatically'
    );
  });
});
