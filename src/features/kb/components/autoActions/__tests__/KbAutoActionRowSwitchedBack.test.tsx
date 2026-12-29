/** An action the nightly check moved from Automatic back to Shadow says when and why on its row. */
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { KbAutoActionRow } from '../KbAutoActionRow';
import type { KbAutoSwitchedBack } from '@/features/kb/services/kbAutoActions.service';

const renderRow = (switchedBack: KbAutoSwitchedBack | null) =>
  render(
    <ul>
      <KbAutoActionRow
        action="hold"
        state={{
          mode: 'shadow',
          threshold: null,
          agreement: { decided: 0, agreed: 0, rate: null, atThreshold: null },
          gate: { allowed: false, needRated: 22, rate: null, reason: 'not_enough_rated' },
          switchedBack,
          wouldAct: 0,
          actedLast90d: 0,
          blockedBy: [],
        }}
        canEdit
        canOverrideGate={false}
        onChanged={vi.fn()}
      />
    </ul>
  );

describe('an action switched back to Shadow', () => {
  it('says when, and how many people disagreed with', () => {
    renderRow({ at: '2026-12-28T05:00:00Z', acted: 40, disagreed: 6 });
    expect(screen.getByText(/Switched back from Automatic on .*2026/)).toHaveTextContent(
      'people undid or disagreed with 6 of the 40 entries it changed'
    );
  });

  it('says nothing when a person chose Shadow', () => {
    renderRow(null);
    expect(screen.queryByText(/Switched back from Automatic/)).toBeNull();
  });
});
