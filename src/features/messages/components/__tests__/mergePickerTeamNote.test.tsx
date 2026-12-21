/**
 * Merge picker option (a): only people in the survivor's team are offered to keep the merged
 * thread; the others are named once under the choice, and named again in a toast when a merge
 * settles without asking. An older backend (no notInTeamIds) shows no line. Invented data.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type * as MergeServiceModule from '@/features/messages/services/conversationMerge.service';

const merge = vi.fn();
vi.mock('@/features/messages/services/conversationMerge.service', async () => {
  const real = await vi.importActual<typeof MergeServiceModule>(
    '@/features/messages/services/conversationMerge.service'
  );
  return { ...real, conversationMergeService: { ...real.conversationMergeService, merge } };
});
vi.mock('@/hooks/useCurrentOrgCode', () => ({ useCurrentOrgCode: () => 'ABC' }));
const toastInfo = vi.fn();
vi.mock('@/lib/toast', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: (...args: unknown[]): void => {
      toastInfo(...args);
    },
  },
}));

const loggerError = vi.fn();
vi.mock('@/lib/logger', () => ({
  logger: {
    error: (...args: unknown[]): void => {
      loggerError(...args);
    },
    warn: vi.fn(),
    info: vi.fn(),
    debug: vi.fn(),
  },
}));

const { MergeAssigneeConflictError } = await import(
  '@/features/messages/services/conversationMerge.service'
);
const { MergeConfirmDialog } = await import('../MergeConfirmDialog');

const row = (
  id: number,
  publicId: string,
  createdAt: string,
  assigneeId: number,
  name: string
) => ({
  id,
  publicId,
  subject: `Order question ${id}`,
  createdAt,
  sender: `customer${id}@example.com`,
  assigneeId,
  assigneeName: name,
});
const OLDEST = row(101, 'ABC-SUP-1', '2026-09-01T00:00:00Z', 7, 'Alex Example');
const MIDDLE = row(102, 'ABC-SUP-2', '2026-09-02T00:00:00Z', 9, 'Brook Sample');
const NEWEST = row(103, 'ABC-SUP-3', '2026-09-03T00:00:00Z', 11, 'Casey Outside');

beforeEach(() => {
  merge.mockReset();
  toastInfo.mockReset();
  loggerError.mockReset();
});
const FAILED = /could not be merged/;

const open = (onMerged = vi.fn(), onOpenChange = vi.fn()) =>
  render(
    <MergeConfirmDialog
      open
      rows={[OLDEST, MIDDLE, NEWEST]}
      onOpenChange={onOpenChange}
      onMerged={onMerged}
    />
  );

describe('merge picker: people outside the team', () => {
  it('offers members only and names the others once under the choice', async () => {
    merge.mockRejectedValueOnce(new MergeAssigneeConflictError([7, 9], [11]));
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Merge' }));
    expect(await screen.findByRole('button', { name: 'Alex Example' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Brook Sample' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Casey Outside' })).toBeNull();
    expect(
      screen.getByText("Casey Outside can't keep it: not in this thread's team.")
    ).toBeInTheDocument();
  });

  it('an older backend (no notInTeamIds) shows the choice with no line', async () => {
    merge.mockRejectedValueOnce(new MergeAssigneeConflictError([7, 9]));
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Merge' }));
    await screen.findByRole('button', { name: 'Alex Example' });
    expect(screen.queryByText(/not in this thread's team/)).toBeNull();
  });

  it('after a settled merge, says who was unassigned and why', async () => {
    merge.mockResolvedValueOnce({ notInTeamIds: [11, 9] });
    const onMerged = vi.fn();
    open(onMerged);
    fireEvent.click(screen.getByRole('button', { name: 'Merge' }));
    await waitFor(() => expect(onMerged).toHaveBeenCalled());
    expect(toastInfo).toHaveBeenCalledWith(
      "Casey Outside and Brook Sample unassigned: not in this thread's team."
    );
  });

  it('a settled merge on an older backend (resolves undefined) says nothing more', async () => {
    merge.mockResolvedValueOnce(undefined);
    const onMerged = vi.fn();
    open(onMerged);
    fireEvent.click(screen.getByRole('button', { name: 'Merge' }));
    await waitFor(() => expect(onMerged).toHaveBeenCalled());
    expect(toastInfo).not.toHaveBeenCalled();
    // A merge that worked is never reported as failed, nor logged as one.
    expect(screen.queryByText(FAILED)).toBeNull();
    expect(loggerError).not.toHaveBeenCalled();
  });

  it('a fault in the caller after a merge that worked is logged, not shown as a failed merge', async () => {
    merge.mockResolvedValueOnce({ notInTeamIds: [11] });
    const fault = new Error('follow-up broke');
    const onMerged = vi.fn(() => {
      throw fault;
    });
    const onOpenChange = vi.fn();
    open(onMerged, onOpenChange);
    fireEvent.click(screen.getByRole('button', { name: 'Merge' }));
    await waitFor(() => expect(onMerged).toHaveBeenCalled());
    await waitFor(() => expect(loggerError).toHaveBeenCalledWith(expect.any(String), fault));
    expect(screen.queryByText(FAILED)).toBeNull();
    // The note still shows: the merge worked.
    expect(toastInfo).toHaveBeenCalledWith("Casey Outside unassigned: not in this thread's team.");
    // The dialog closes: left open, a second Merge would re-send threads already merged.
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('a caller whose follow-up rejects after a merge that worked is logged and the dialog closes', async () => {
    merge.mockResolvedValueOnce({ notInTeamIds: [] });
    const fault = new Error('async follow-up broke');
    const onMerged = vi.fn(async () => {
      await Promise.resolve();
      throw fault;
    });
    const onOpenChange = vi.fn();
    open(onMerged, onOpenChange);
    fireEvent.click(screen.getByRole('button', { name: 'Merge' }));
    await waitFor(() => expect(loggerError).toHaveBeenCalledWith(expect.any(String), fault));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(screen.queryByText(FAILED)).toBeNull();
  });

  it('an async follow-up keeps Merge busy until it settles', async () => {
    merge.mockResolvedValueOnce({ notInTeamIds: [] });
    let settle: () => void = () => undefined;
    const onMerged = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          settle = resolve;
        })
    );
    open(onMerged);
    const mergeButton = screen.getByRole('button', { name: 'Merge' });
    fireEvent.click(mergeButton);
    await waitFor(() => expect(onMerged).toHaveBeenCalled());
    fireEvent.click(mergeButton);
    expect(merge).toHaveBeenCalledTimes(1);
    await act(async () => {
      settle();
      await Promise.resolve();
    });
    await waitFor(() => expect(mergeButton).not.toBeInactive());
  });

  it('a fault while showing the team note is logged, and the merge is not shown as failed', async () => {
    merge.mockResolvedValueOnce({ notInTeamIds: [11] });
    const fault = new Error('toast broke');
    toastInfo.mockImplementationOnce(() => {
      throw fault;
    });
    const onMerged = vi.fn();
    open(onMerged);
    fireEvent.click(screen.getByRole('button', { name: 'Merge' }));
    await waitFor(() =>
      expect(loggerError).toHaveBeenCalledWith('Failed to show the merge team note', fault)
    );
    expect(onMerged).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(FAILED)).toBeNull();
  });

  it('a pick refused because that person left the team says so in our words, and does not re-send', async () => {
    merge.mockRejectedValueOnce(new MergeAssigneeConflictError([7, 9])).mockRejectedValueOnce(
      Object.assign(new Error('http'), {
        status: 400,
        data: { success: false, error: 'assignee_not_in_team', data: { assigneeId: 9 } },
      })
    );
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Merge' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Brook Sample' }));
    expect(
      await screen.findByText(
        "This person is no longer in this thread's team. Reload and try again."
      )
    ).toBeInTheDocument();
    expect(screen.queryByText('assignee_not_in_team')).toBeNull();
    expect(merge).toHaveBeenCalledTimes(2);
  });

  it('after a pick from a choice that already named them, the toast does not repeat the names', async () => {
    merge
      .mockRejectedValueOnce(new MergeAssigneeConflictError([7, 9], [11]))
      .mockResolvedValueOnce({ notInTeamIds: [11] });
    const onMerged = vi.fn();
    open(onMerged);
    fireEvent.click(screen.getByRole('button', { name: 'Merge' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Alex Example' }));
    await waitFor(() => expect(onMerged).toHaveBeenCalled());
    expect(toastInfo).not.toHaveBeenCalled();
  });
});
