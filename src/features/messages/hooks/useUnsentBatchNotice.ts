import { useEffect } from 'react';
import { ACTION_LABEL } from '@/lib/bulkActions';
import { toast } from '@/lib/toast';
import { takeUnsentBatchNotice, type UnsentBatches } from '../stores/bulkBatchRunStore';

const threads = (count: number): string => `${count} ${count === 1 ? 'thread' : 'threads'}`;

/** The words for a split run that a reload cut short. */
export const describeUnsentBatches = ({ action, unsent }: UnsentBatches): string =>
  `${ACTION_LABEL[action]} was cut short by a reload: ${threads(unsent)} of the selection ` +
  'were never sent, and the batch being sent at that moment may not have finished. ' +
  'Select the threads again to finish.';

/**
 * Once per page load of the threads page: if the last load of this tab left batches of a split
 * bulk run unsent (the page was reloaded or closed mid-run), say how many. The record is removed
 * as it is read, so it is said once.
 */
export const useUnsentBatchNotice = (): void => {
  useEffect(() => {
    // Async: a duplicated tab first asks whether the original is still sending.
    void takeUnsentBatchNotice().then((unsent) => {
      if (unsent) toast.error(describeUnsentBatches(unsent));
    });
  }, []);
};
