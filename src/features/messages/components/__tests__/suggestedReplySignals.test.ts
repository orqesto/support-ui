import { describe, expect, it } from 'vitest';
import { suggestedReplyChip } from '../inboxCardHelpers';
import { previewWithParagraphs } from '../MessageGhostBubble';

const thread = (status = 'open', lastReplyFromClient: boolean | null = true) =>
  ({ latestMessage: { status, lastReplyFromClient } }) as never;
const msg = (suggestedAnswer: unknown) => ({ metadata: { suggestedAnswer } }) as never;

describe('suggested reply chip on the thread card (list + kanban)', () => {
  it('a keyword rule reply in Check only: "Rule reply ready" naming the rule', () => {
    const chip = suggestedReplyChip(
      msg({ source: 'keyword_rule', wouldSend: true, keywordRule: { name: 'No tracking' } }),
      thread(),
      false
    );
    expect(chip?.label).toBe('Rule reply ready');
    expect(chip?.tooltip).toContain('"No tracking"');
  });
  it('a pick the check did not confirm: "Rule suggestion"', () => {
    expect(
      suggestedReplyChip(
        msg({ source: 'keyword_rule', suggestedOnly: true, declined: true }),
        thread(),
        false
      )?.label
    ).toBe('Rule suggestion');
  });
  it('CONTROL: suggestedOnly + wouldSend without declined does not say the check did not confirm it', () => {
    const chip = suggestedReplyChip(
      msg({ source: 'keyword_rule', suggestedOnly: true, wouldSend: true }),
      thread(),
      false
    );
    expect(chip?.label).toBe('Rule reply ready');
    expect(chip?.tooltip).not.toContain('did not confirm');
  });
  it('an AI draft: "Suggested reply"; hidden while AI drafts are off', () => {
    expect(suggestedReplyChip(msg({ source: 'ai', answer: 'x' }), thread(), false)?.label).toBe(
      'Suggested reply'
    );
    expect(suggestedReplyChip(msg({ source: 'ai', answer: 'x' }), thread(), true)).toBeNull();
  });
  it('CONTROL: no draft, a finished thread, or our reply last ⇒ no chip', () => {
    expect(suggestedReplyChip(msg(null), thread(), false)).toBeNull();
    expect(
      suggestedReplyChip(msg({ source: 'keyword_rule' }), thread('resolved'), false)
    ).toBeNull();
    expect(
      suggestedReplyChip(msg({ source: 'keyword_rule' }), thread('open', false), false)
    ).toBeNull();
  });
});

describe('suggested reply preview keeps paragraphs', () => {
  it('plain text with blank lines', () => {
    expect(previewWithParagraphs('Dear A,\n\nThank you!\n\nBest regards')).toBe(
      'Dear A,\n\nThank you!\n\nBest regards'
    );
  });
  it('html paragraphs and <br>, entities decoded, tags gone', () => {
    expect(previewWithParagraphs('<p>Dear A,</p><p>Thanks &amp; bye<br>The team</p>')).toBe(
      'Dear A,\n\nThanks & bye\nThe team'
    );
  });
});
