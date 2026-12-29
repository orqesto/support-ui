/** A keyword rule that only suggests: the draft and the Activity name the RULE, not the mode. */
import { describe, expect, it } from 'vitest';
import { SUGGESTION_RULE_ONLY, SUGGESTION_WOULD_SEND, suggestionSublabelOf } from '../aiFlagCopy';
import { autoStatusText } from '../ghostAutoStatus';
import { autoReplyWithheldLabel } from '../messageActivityTimeline';
import { toGhostOption } from '../messageDetailConstants';

const draft = {
  answer: 'Our refund policy: example.com/refunds',
  source: 'keyword_rule',
  keywordRule: { id: 1, name: 'Returns' },
  wouldSend: true,
};
const badge = (sa: object) => {
  const option = toGhostOption(sa as Parameters<typeof toGhostOption>[0]);
  return option && autoStatusText(option);
};

describe('a kept reply of a rule set to "Only suggest the reply"', () => {
  it('the badge and the pill say the rule does not send', () => {
    expect(badge({ ...draft, ruleSuggestsOnly: true })).toBe('Suggested · this rule does not send');
    expect(suggestionSublabelOf({ ...draft, ruleSuggestsOnly: true })).toContain(
      SUGGESTION_RULE_ONLY
    );
  });

  it('CONTROL: without the mark (check-only mode, an older backend) the words are unchanged', () => {
    expect(badge(draft)).toBe('Check only · would have been sent');
    expect(suggestionSublabelOf(draft)).toContain(SUGGESTION_WOULD_SEND);
  });

  it('the Activity line says the same, and never "check-only mode"', () => {
    const details = { reason: 'would_send', replyPath: 'keyword_rule', ruleNames: ['Returns'] };
    const line = autoReplyWithheldLabel({ ...details, ruleSuggestsOnly: true });
    expect(line).toContain('this rule only suggests');
    expect(line).not.toContain('check-only');
    expect(autoReplyWithheldLabel(details)).toContain('check-only mode');
  });
});
