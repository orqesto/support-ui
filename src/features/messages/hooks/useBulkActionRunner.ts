import { useCallback, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { type BulkAction } from '@/lib/bulkActions';
import { getApiErrorMessage } from '@/lib/errorMessages';
import { toast } from '@/lib/toast';
import type { BulkConfirmValues } from '../components/bulk/BulkConfirmDialog';
import { describeResult } from '../components/bulk/bulkResultMessage';
import type { useBulkSelection } from '../components/bulk/useBulkSelection';
import type { MessagesKanbanHandle } from '../components/kanbanBoard/kanbanBoardModel';
import { BULK_TARGET_COLUMN } from '../components/messagesPage/messagesPageConstants';
import { newBulkRunId } from '../services/bulk.service';
import {
  BulkRequestTimedOut,
  describeBatchFailures,
  isBatched,
  runInBatches,
  runWithTimeout,
  TIMED_OUT_TEXT,
} from '../services/bulkBatches';
import { useBulkBatchRunStore } from '../stores/bulkBatchRunStore';
import { noteReanalyseAsked, useReanalyseRunStore } from '../stores/reanalyseRunStore';
import type { useMessagesData } from './useMessagesData';

type Data = ReturnType<typeof useMessagesData>;

/** Counts the runs started in this page load (a key per click, see `clickKey`). */
let clickCount = 0;

export const useBulkActionRunner = ({
  bulkAction,
  setBulkAction,
  setBulkRunning,
  kanbanRef,
  bulkSelection,
  bumpKanban,
  fetchMessages,
  messagesPagination,
  orgCode,
}: {
  bulkAction: BulkAction | null;
  setBulkAction: Dispatch<SetStateAction<BulkAction | null>>;
  setBulkRunning: Dispatch<SetStateAction<boolean>>;
  kanbanRef: RefObject<MessagesKanbanHandle | null>;
  bulkSelection: ReturnType<typeof useBulkSelection>;
  bumpKanban: () => void;
  fetchMessages: Data['fetchMessages'];
  messagesPagination: Data['messagesPagination'];
  orgCode: string | null | undefined;
}) => {
  /**
   * Run the chosen bulk action over the current selection.
   *
   * The SERVER decides eligibility again at this point — the preview the dialog showed may be
   * seconds old, and a thread can change in between. Whatever comes back is reported as it is:
   * applied, skipped with a reason, or failed.
   */
  const runBulkAction = useCallback(
    async (values: BulkConfirmValues) => {
      if (!bulkAction) return;
      // ⛔ One split run at a time in this page load (release audit 2026-12-21, LOW-1). The run
      // outlives the page (Back unmounts it, the batches go on), and its "Batch x of y", its unsent
      // record and its "Leave site?" guard are one slot each: a second run's numbers showed in the
      // first's place, and the first's end dropped the guard while the second still had batches
      // to send. Refused, not queued: the agent sees why and can try again when it has finished.
      const sending = useBulkBatchRunStore.getState().progress;
      if (sending) {
        toast.error(
          `A bulk action is still being sent (batch ${sending.batch} of ${sending.of}). Try again when it has finished.`
        );
        return;
      }
      setBulkRunning(true);
      // ⛔ The run's OWN selection, fixed at the click. When it ends, these threads (and only
      // these) leave the selection; the threads of its failed batches come back for the retry.
      // A thread the agent selected while the run worked stays selected — the end of a run of
      // minutes must not wipe a selection it never made.
      const runIds = [...bulkSelection.selectedIds];
      // The board moves the cards NOW, not when the server answers: a bulk resolve of 60 threads
      // can take minutes on a busy database, and the cards sat in place the whole time (or for
      // good, when the request timed out). The re-read after the run confirms or corrects it.
      const movesTo = BULK_TARGET_COLUMN[bulkAction];
      if (movesTo !== undefined) kanbanRef.current?.optimisticMoveMany(runIds, movesTo);
      const options = {
        title: values.title,
        trainFilter: values.trainFilter,
        assigneeId: values.assigneeId,
      };
      // ONE id for this run, sent with each of its requests (every batch of a split run): the
      // server can then tell one run of 250 from three runs (bulk.service.ts `run`).
      const runId = newBulkRunId();
      // This click, for the Reanalyse panel: Hide holds for all of its batches (reanalyseRunStore).
      clickCount += 1;
      const clickKey = `click-${clickCount}`;
      // "Reanalyse did not run" is said only in the tab that asked (useHeaderEffects).
      if (bulkAction === 'reanalyse') noteReanalyseAsked(runIds);
      try {
        // A selection over the server's 100-thread cap (every action but create_ticket, see
        // bulkBatches.ts NOT_SPLIT): batches of 100, one after another. A Reanalyse batch's queued
        // ids join the progress panel as soon as it answers; a failed batch is reported and its
        // threads stay selected, so a second click retries exactly them.
        if (isBatched(bulkAction, runIds)) {
          const batchRun = useBulkBatchRunStore.getState();
          const { result, batchFailures } = await runInBatches(bulkAction, runIds, options, runId, {
            onBatchApplied: (applied) => {
              if (bulkAction === 'reanalyse')
                useReanalyseRunStore.getState().track(applied, clickKey);
            },
            // The confirm dialog shows "Batch 2 of 3 · 100 of 250 threads done" while it works.
            // While later batches remain unsent, the page asks before it is left, and a reload
            // anyway is told how many were not sent (bulkBatchRunStore).
            onBatchStart: ({ batch, of, done, total, unsent }) =>
              batchRun.sending({ action: bulkAction, batch, of, done, total }, unsent),
          }).finally(() => batchRun.end());
          const outcome = describeResult(bulkAction, result, orgCode);
          if (batchFailures.length > 0) toast.error(describeBatchFailures(batchFailures));
          if (outcome.tone === 'warning') toast.error(outcome.text);
          else toast.success(outcome.text);
          bulkSelection.deselectMany(runIds);
          if (batchFailures.length > 0)
            bulkSelection.selectMany(batchFailures.flatMap((failure) => failure.ids));
          else setBulkAction(null);
          bumpKanban();
          void fetchMessages(messagesPagination.page, true);
          return;
        }
        // The same 3 min stop as a batch (bulkBatches.ts BULK_REQUEST_TIMEOUT_MS).
        const response = await runWithTimeout(bulkAction, runIds, options, runId);
        if (!response.success) {
          toast.error('The bulk action could not be run');
          if (movesTo !== undefined) bumpKanban();
          return;
        }
        if (!response.data) {
          toast.error('The bulk action returned nothing to report');
          // Outcome unknown: show what the server holds rather than the cards moved ahead of it.
          if (movesTo !== undefined) bumpKanban();
          return;
        }
        const outcome = describeResult(bulkAction, response.data, orgCode);
        // The queued threads join the progress panel (ReanalyseProgressPanel): done of total and
        // the time left. Only the APPLIED ids — a refused thread was never queued.
        if (bulkAction === 'reanalyse')
          useReanalyseRunStore.getState().track(response.data.applied, clickKey);
        if (outcome.tone === 'warning') toast.error(outcome.text);
        else toast.success(outcome.text);

        bulkSelection.deselectMany(runIds);
        setBulkAction(null);
        // One refresh for the whole run: the board keeps its loaded pages and scroll (#453).
        bumpKanban();
        void fetchMessages(messagesPagination.page, true);
      } catch (err) {
        toast.error(
          err instanceof BulkRequestTimedOut
            ? `The bulk action ${TIMED_OUT_TEXT}. It may still finish on the server; the threads stay selected.`
            : (getApiErrorMessage(err) ?? 'The bulk action could not be run')
        );
        // The cards were moved ahead of the answer; put the board back to what the server holds.
        if (movesTo !== undefined) bumpKanban();
      } finally {
        setBulkRunning(false);
      }
    },
    [
      bulkAction,
      bulkSelection,
      bumpKanban,
      fetchMessages,
      messagesPagination.page,
      orgCode,
      kanbanRef,
      setBulkAction,
      setBulkRunning,
    ]
  );
  return runBulkAction;
};
