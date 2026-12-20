import type { ComponentProps } from 'react';
import { useReanalyseProgress } from '../../hooks/useReanalyseProgress';
import { BulkActionBar } from './BulkActionBar';
import { ReanalyseProgressPanel } from './ReanalyseProgressPanel';

/**
 * The bottom of the thread list: a bulk Reanalyse's progress stacked ABOVE the bulk action bar, in
 * one sticky dock. The panel used to be `position: fixed` at the window's left edge; on desktop the
 * open sidebar was drawn over it (only its Hide button showed) and, while it stayed open, it
 * covered the left end of the bar ("2 selected"). Inside the list it sits beside the sidebar at
 * whatever width the sidebar has (open, rail, mobile drawer) and the bar keeps its own space below.
 */
export const BulkDock = (props: ComponentProps<typeof BulkActionBar>) => {
  const reanalyseProgress = useReanalyseProgress();
  if (!reanalyseProgress.active && props.selectedCount === 0) return null;
  return (
    <div className="sticky bottom-0 z-20 space-y-2" data-testid="bulk-dock">
      <ReanalyseProgressPanel state={reanalyseProgress} />
      <BulkActionBar {...props} />
    </div>
  );
};
