/**
 * Two refusals of a bulk Assign (the server skips a repeat): `already_assigned` (the thread
 * already belongs to the person chosen) and `already_unassigned` ("Nobody" on a thread with no
 * owner). Each is worded in the confirm step's counts and the result line, never the "not eligible
 * for this action" fallback for a reason this build does not know. Invented data.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/services/assignment.service', () => ({
  assignmentService: { getAssignableUsers: () => Promise.resolve([]) },
}));

const { groupRefusals, REFUSAL_TEXT } = await import('../bulkActions');
const { describeResult } = await import('../bulkResultMessage');
const { BulkConfirmDialog } = await import('../BulkConfirmDialog');

afterEach(cleanup);

const FALLBACK = 'not eligible for this action';

describe('a repeat Assign is skipped with its own words', () => {
  it('both reasons have their sentence, not the fallback', () => {
    const grouped = groupRefusals([
      { id: 1, reason: 'already_assigned' },
      { id: 2, reason: 'already_assigned' },
      { id: 3, reason: 'already_unassigned' },
    ]);
    expect(grouped).toEqual([
      { reason: 'already_assigned', count: 2, text: 'already assigned to that person' },
      { reason: 'already_unassigned', count: 1, text: 'already without an owner' },
    ]);
    expect(REFUSAL_TEXT.already_assigned).not.toBe(FALLBACK);
    expect(REFUSAL_TEXT.already_unassigned).not.toBe(FALLBACK);
  });

  it('the result line (the toast after a run) names them', () => {
    const outcome = describeResult('assign', {
      action: 'assign',
      applied: [4, 5],
      refused: [
        { id: 1, reason: 'already_assigned' },
        { id: 2, reason: 'already_assigned' },
      ],
      failed: [],
    });
    expect(outcome.text).toBe('Assign: 2 threads · 2 skipped (already assigned to that person).');

    const cleared = describeResult('assign', {
      action: 'assign',
      applied: [],
      refused: [{ id: 3, reason: 'already_unassigned' }],
      failed: [],
    });
    expect(cleared.text).toContain('1 skipped (already without an owner)');
  });

  it('the confirm step counts them with their words', () => {
    render(
      <BulkConfirmDialog
        open
        action="assign"
        preview={{
          action: 'assign',
          eligible: [4],
          refused: [
            { id: 1, reason: 'already_assigned' },
            { id: 2, reason: 'already_assigned' },
            { id: 3, reason: 'already_unassigned' },
          ],
        }}
        selectedCount={4}
        running={false}
        onOpenChange={() => undefined}
        onConfirm={() => undefined}
      />
    );
    expect(screen.getByText('already assigned to that person')).toBeInTheDocument();
    expect(screen.getByText('already without an owner')).toBeInTheDocument();
    expect(screen.queryByText(FALLBACK)).toBeNull();
  });
});
