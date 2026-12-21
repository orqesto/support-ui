import type { Dispatch, SetStateAction } from 'react';
import { useSearchParams } from 'react-router-dom';
import { type BulkAction } from '@/lib/bulkActions';
import { getConvUrlId } from '@/lib/messageHelpers';
import { useCurrentOrgCode } from '@/hooks/useCurrentOrgCode';
import { toast } from '@/lib/toast';
import type { useMessagesData } from '../../hooks/useMessagesData';
import { BulkConfirmDialog, type BulkConfirmValues } from '../bulk/BulkConfirmDialog';
import { BulkMergeDialog } from '../bulk/BulkMergeDialog';
import { useBulkBatchRunStore } from '../../stores/bulkBatchRunStore';
import { useUnsentBatchNotice } from '../../hooks/useUnsentBatchNotice';
import type { useBulkSelection } from '../bulk/useBulkSelection';
import { useBulkWritingNote } from '../../presence/bulkWriting';

type Data = ReturnType<typeof useMessagesData>;

/**
 * The bulk confirm and merge dialogs (moved from MessagesPage). A bulk Reanalyse's progress is in
 * BulkDock, above the bulk bar. The confirm also says how many of
 * the selected threads have a colleague writing a reply (thread presence, spec §5.5).
 */
export const BulkDialogs = ({
  bulkAction,
  setBulkAction,
  bulkSelection,
  bulkRunning,
  runBulkAction,
  bulkMergeOpen,
  setBulkMergeOpen,
  bumpKanban,
  fetchMessages,
  messagesPagination,
  openMessageId,
}: {
  bulkAction: BulkAction | null;
  setBulkAction: Dispatch<SetStateAction<BulkAction | null>>;
  bulkSelection: ReturnType<typeof useBulkSelection>;
  bulkRunning: boolean;
  runBulkAction: (values: BulkConfirmValues) => Promise<void>;
  bulkMergeOpen: boolean;
  setBulkMergeOpen: Dispatch<SetStateAction<boolean>>;
  bumpKanban: () => void;
  fetchMessages: Data['fetchMessages'];
  messagesPagination: Data['messagesPagination'];
  /**
   * The thread open in the panel, if any. When a merge takes it away, the panel opens the thread
   * it went into: it is deleted now, and a panel left on it read it again on every live update,
   * each read a 404 "Thread not found".
   */
  openMessageId?: number;
}) => {
  const [, setSearchParams] = useSearchParams();
  // The same cached read as the page's (one query key), not a request of its own.
  const orgCode = useCurrentOrgCode();
  const writingNote = useBulkWritingNote(bulkAction, bulkSelection.selectedIds);
  // A selection over 100 being sent in batches: "Batch 2 of 3 · 100 of 250 threads done".
  const batchProgress = useBulkBatchRunStore((state) => state.progress);
  // A split run that a reload cut short: say once how many threads were never sent.
  useUnsentBatchNotice();
  return (
    <>
      <BulkConfirmDialog
        open={bulkAction !== null}
        action={bulkAction}
        preview={bulkAction ? (bulkSelection.previews[bulkAction] ?? null) : null}
        selectedCount={bulkSelection.selectedIds.length}
        running={bulkRunning}
        writingNote={writingNote}
        batchProgress={batchProgress}
        onOpenChange={(open) => {
          if (!open) setBulkAction(null);
        }}
        onConfirm={(values) => void runBulkAction(values)}
      />

      <BulkMergeDialog
        open={bulkMergeOpen}
        selectedIds={bulkSelection.selectedIds}
        onOpenChange={setBulkMergeOpen}
        onMerged={(survivor) => {
          const openWentAway =
            openMessageId !== undefined &&
            openMessageId !== survivor.id &&
            bulkSelection.selectedIds.includes(openMessageId);
          setBulkMergeOpen(false);
          bulkSelection.clear();
          // The URL names the open thread; its read replaces the panel (useMessagesUrlSync).
          if (openWentAway)
            setSearchParams((params) => {
              const next = new URLSearchParams(params);
              next.set('id', getConvUrlId(survivor, orgCode));
              return next;
            });
          toast.success(`Merged into ${getConvUrlId(survivor, orgCode)}`);
          bumpKanban();
          void fetchMessages(messagesPagination.page, true);
        }}
      />
    </>
  );
};
