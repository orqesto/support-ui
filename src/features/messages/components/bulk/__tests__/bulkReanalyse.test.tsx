/**
 * Bulk Reanalyse: shown only when the server previews it (it refuses without manage-messages),
 * a confirm sentence that says people's earlier moves are overridden, and one sentence per
 * result. Invented data.
 */
import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { BulkActionBar } from '../BulkActionBar';
import {
  ACTION_LABEL,
  BULK_ACTIONS,
  REFUSAL_TEXT,
  confirmSentence,
  type BulkResult,
  type RefusalReason,
} from '../bulkActions';
import { describeResult } from '../bulkResultMessage';

const result = (extra: Partial<BulkResult> = {}): BulkResult => ({
  action: 'reanalyse',
  refused: [],
  applied: [],
  failed: [],
  ...extra,
});

describe('bulk Reanalyse', () => {
  it('is a known action with a label', () => {
    expect(BULK_ACTIONS).toContain('reanalyse');
    expect(ACTION_LABEL.reanalyse).toBe('Reanalyse');
  });

  it('is offered when the preview exists and absent without one (no permission = no preview)', () => {
    const base = { selectedCount: 2, loading: false, onPick: vi.fn(), onClear: vi.fn() };
    const { rerender } = render(
      <BulkActionBar
        {...base}
        previews={{ reanalyse: { action: 'reanalyse', eligible: [1, 2], refused: [] } }}
      />
    );
    expect(screen.getByRole('button', { name: /^Reanalyse$/ })).toBeTruthy();
    rerender(<BulkActionBar {...base} previews={{}} />);
    expect(screen.queryByRole('button', { name: /Reanalyse/ })).toBeNull();
  });

  it('the confirm sentence says both are decided again, also where a person set them', () => {
    expect(confirmSentence('reanalyse', 4, 4)).toBe(
      'Reanalyse 4 threads: their team and category are decided again with the current rules and, where trusted, AI — also where a person set them.'
    );
    expect(confirmSentence('reanalyse', 1, 3)).toMatch(/^Reanalyse 1 thread:/);
    expect(confirmSentence('resolve', 2, 2)).toBe('This will resolve all 2 selected.');
  });

  it('has words for every new refusal reason', () => {
    for (const reason of ['not_email', 'in_flight', 'quota', 'in_spam'] as RefusalReason[]) {
      expect(REFUSAL_TEXT[reason].length).toBeGreaterThan(0);
    }
  });

  it('says queued, not done, for applied threads', () => {
    const out = describeResult('reanalyse', result({ applied: [1, 2, 3] }));
    expect(out.text).toBe(
      'Reanalyse: 3 threads queued — each thread shows its result when it finishes.'
    );
    expect(out.tone).toBe('success');
  });

  it('names in progress, quota and not-email refusals', () => {
    expect(
      describeResult('reanalyse', result({ refused: [{ id: 1, reason: 'in_flight' }] })).text
    ).toMatch(/1 skipped \(already being reanalysed\)/);
    expect(
      describeResult('reanalyse', result({ refused: [{ id: 1, reason: 'quota' }] })).text
    ).toMatch(/skipped \(.*AI.*\)/);
    expect(
      describeResult('reanalyse', result({ refused: [{ id: 1, reason: 'not_email' }] })).text
    ).toMatch(/skipped \(.*email.*\)/);
    expect(
      describeResult('reanalyse', result({ refused: [{ id: 1, reason: 'in_spam' }] })).text
    ).toMatch(/Nothing to reanalyse/);
  });

  it('a failed queueing is a warning', () => {
    const out = describeResult('reanalyse', result({ failed: [{ id: 9, error: 'x' }] }));
    expect(out.tone).toBe('warning');
  });
});
