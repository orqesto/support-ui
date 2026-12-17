import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Message } from '@/types';
import { SignalMarks } from '../SignalMarks';
import { CHIP_LABELS, KB_FILTER_LABEL, KB_OUTCOME_LABELS } from '../signalLabels';

const msg = (extra: Record<string, unknown>): Message =>
  ({ id: 1, ...extra }) as unknown as Message;

describe('SignalMarks', () => {
  it('shows the keyword mark with the filter option label and names the rule in the tooltip', async () => {
    render(
      <SignalMarks message={msg({ keywordReply: { ruleId: 4, ruleName: 'Opening hours' } })} />
    );
    expect(screen.getByText(CHIP_LABELS.keyword_reply)).toBeTruthy();
    expect(screen.getByText('Keyword auto-reply')).toBeTruthy();
    fireEvent.mouseEnter(screen.getByText('Keyword auto-reply'));
    expect(await screen.findByText('Keyword rule "Opening hours"')).toBeTruthy();
  });

  it.each(Object.entries(KB_OUTCOME_LABELS))(
    'KB outcome %s reads "KB: <option label>"',
    (value, label) => {
      render(<SignalMarks message={msg({ kbOutcome: value })} />);
      expect(screen.getByText(`${KB_FILTER_LABEL}: ${label}`)).toBeTruthy();
    }
  );

  it('shows the exact KB words', () => {
    render(<SignalMarks message={msg({ kbOutcome: 'saved_cleaned' })} />);
    expect(screen.getByText('KB: Saved · cleaned by Odly')).toBeTruthy();
  });

  it('shows both marks together', () => {
    render(
      <SignalMarks
        message={msg({ keywordReply: { ruleId: 1, ruleName: 'R' }, kbOutcome: 'failed' })}
      />
    );
    expect(screen.getByText('Keyword auto-reply')).toBeTruthy();
    expect(screen.getByText('KB: Failed')).toBeTruthy();
  });

  it('shows no KB mark for an unknown outcome', () => {
    const { container } = render(<SignalMarks message={msg({ kbOutcome: 'weird' })} />);
    expect(container.innerHTML).toBe('');
  });

  it('renders nothing for missing and null fields', () => {
    expect(render(<SignalMarks message={msg({})} />).container.innerHTML).toBe('');
    expect(
      render(<SignalMarks message={msg({ keywordReply: null, kbOutcome: null })} />).container
        .innerHTML
    ).toBe('');
  });
});
