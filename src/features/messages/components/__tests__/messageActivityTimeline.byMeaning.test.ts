/**
 * A keyword rule matched by MEANING (its description, no keyword in the email): the Activity says
 * so when the record carries `matchedBy: 'meaning'`. The backend does not send the field yet — a
 * record without it reads exactly as before. Invented data.
 */
import { describe, expect, it } from 'vitest';
import { auditEntryLabel } from '../messageActivityTimeline';

const sent = (extra: Record<string, unknown>) =>
  auditEntryLabel('message.auto_reply_sent', { ruleName: 'Returns', ...extra });
const withheld = (extra: Record<string, unknown>) =>
  auditEntryLabel('message.auto_reply_withheld', { ruleNames: ['Returns'], ...extra });

describe('Activity — a rule matched by meaning', () => {
  it('sent: "(matched by meaning)" in place of the keyword', () => {
    expect(sent({ matchedBy: 'meaning' })).toBe(
      'Auto-reply sent by rule "Returns" (matched by meaning)'
    );
    // A keyword on the same record never shows beside it.
    expect(sent({ matchedBy: 'meaning', keyword: 'refund' })).not.toMatch(/keyword/);
  });

  it('check-only: the rule is said to have matched by meaning', () => {
    expect(withheld({ reason: 'would_send', matchedBy: 'meaning' })).toBe(
      'Keyword rule "Returns" (matched by meaning): its reply passed every check and would have been sent — check-only mode, so it was not sent'
    );
  });

  it('held: "matched by meaning but …" with the reason unchanged', () => {
    const plain = withheld({ reason: 'rule_not_asked' });
    const meaning = withheld({ reason: 'rule_not_asked', matchedBy: 'meaning' });
    expect(plain).toMatch(/^Keyword rule "Returns" matched but its reply did not go out: /);
    expect(meaning).toBe(plain.replace(' matched but ', ' matched by meaning but '));
    expect(withheld({ reason: 'send_failed', uncertain: true, matchedBy: 'meaning' })).toMatch(
      /^Keyword rule "Returns" matched by meaning but its reply may not/
    );
  });

  it("`aiCheck` adds nothing: the reason line is the check's verdict", () => {
    expect(withheld({ reason: 'rule_not_asked', aiCheck: { verdict: 'no' } })).toBe(
      withheld({ reason: 'rule_not_asked' })
    );
  });

  it('CONTROL: without the field, or with another value, every line reads as before', () => {
    expect(sent({ keyword: 'refund' })).toBe(
      'Auto-reply sent by rule "Returns" (keyword "refund")'
    );
    expect(sent({ keyword: 'refund', matchedBy: 'keyword' })).toBe(
      'Auto-reply sent by rule "Returns" (keyword "refund")'
    );
    expect(sent({})).toBe('Auto-reply sent by rule "Returns"');
    expect(withheld({ reason: 'would_send' })).toBe(
      'Keyword rule "Returns": its reply passed every check and would have been sent — check-only mode, so it was not sent'
    );
    expect(withheld({ reason: 'would_send', matchedBy: true })).not.toMatch(/meaning/);
  });
});
