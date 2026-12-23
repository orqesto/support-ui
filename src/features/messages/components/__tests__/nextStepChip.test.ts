/**
 * The next-step chip is the backend's `nextStep`, looked up — never derived here from the other
 * fields (thread signals design 2026-12-22 §3.1, §6). A backend that sends no `nextStep` gets no
 * chip at all, never the old card rule.
 */
import { describe, expect, it } from 'vitest';
import type { Message } from '@/types';
import { nextStepChip } from '../nextStepChip';

const row = (over: Record<string, unknown>): Message =>
  ({
    id: 1,
    channel: 'email',
    status: 'open',
    lastReplyFromClient: true,
    createdAt: '2026-12-01T10:00:00Z',
    ...over,
  }) as unknown as Message;

describe('nextStepChip', () => {
  it.each([
    ['review', 'Needs review'],
    ['suggestion', 'Suggestion'],
    ['customer_waits', 'Customer waits'],
  ] as const)('%s → "%s", with a tooltip', (value, label) => {
    const chip = nextStepChip(row({ nextStep: value }));
    expect(chip?.value).toBe(value);
    expect(chip?.label).toBe(label);
    expect(chip?.tooltip.length).toBeGreaterThan(0);
  });

  it('null (nothing for us to do now) → no chip', () => {
    expect(nextStepChip(row({ nextStep: null }))).toBeNull();
  });

  it('absent (an older backend) → no chip, even where the old rule would show one', () => {
    // The old card rule showed "Needs review" for this row and "Suggested reply" for the draft.
    expect(
      nextStepChip(
        row({
          needsHumanReview: true,
          metadata: { suggestedAnswer: { answer: 'Hello', source: 'ai' } },
        })
      )
    ).toBeNull();
    expect(
      nextStepChip(row({ metadata: { suggestedAnswer: { answer: 'Hi', source: 'ai' } } }))
    ).toBeNull();
  });

  it('a value this bundle does not know (a newer backend) → no chip', () => {
    expect(nextStepChip(row({ nextStep: 'something_new' }))).toBeNull();
  });

  it('reads nothing but nextStep: review flags and drafts do not change the chip', () => {
    const chip = nextStepChip(
      row({
        nextStep: 'customer_waits',
        needsHumanReview: true,
        needsReviewReason: 'flood',
        metadata: { suggestedAnswer: { answer: 'Hi', source: 'keyword_rule' } },
      })
    );
    expect(chip?.label).toBe('Customer waits');
  });
});
