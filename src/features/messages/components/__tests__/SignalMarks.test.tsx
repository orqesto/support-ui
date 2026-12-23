import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Message } from '@/types';
import { SignalMarks } from '../SignalMarks';
import { CHIP_LABELS } from '../signalLabels';

const msg = (extra: Record<string, unknown>): Message =>
  ({ id: 1, ...extra }) as unknown as Message;

describe('SignalMarks — the served quiet facts', () => {
  it.each([
    ['ai', 'AI sent an automatic reply on this thread'],
    ['keyword_rule', 'A keyword rule sent an automatic reply on this thread'],
    [null, 'An automatic reply was sent on this thread'],
  ])('Auto-handled (made by %s), the tooltip says who sent it', async (madeBy, tooltip) => {
    render(
      <SignalMarks
        message={msg({ autoHandledAt: '2026-12-01T10:00:00Z', autoReplyMadeBy: madeBy })}
      />
    );
    fireEvent.mouseEnter(screen.getByText(CHIP_LABELS.bot_handled));
    expect(await screen.findByText(tooltip)).toBeTruthy();
  });

  it('Lead, only when the backend serves lead: true', () => {
    render(<SignalMarks message={msg({ lead: true })} />);
    expect(screen.getByText(CHIP_LABELS.lead)).toBeTruthy();
  });

  it('CONTROL: nothing served (an older backend) or false/null → no mark', () => {
    const { container } = render(
      <SignalMarks
        message={msg({
          autoHandledAt: null,
          lead: false,
          botHandled: true,
          isLead: true,
          keywordReply: { ruleId: 4, ruleName: 'Opening hours' },
          kbOutcome: 'saved',
        })}
      />
    );
    expect(container.textContent).toBe('');
  });
});
