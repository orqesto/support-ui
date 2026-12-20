/**
 * The bar that appears once threads are selected.
 *
 * Which actions it offers is the owner's rule (D2): an action that fits NONE of the selection is
 * not shown at all, one that fits some shows how many ("12 of 15"), one that fits all shows
 * plain. The counts come from the server's preview, so the bar can never offer something the
 * server would refuse.
 */
import { X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { usePermissions } from '@/hooks/usePermissions';
import { Permission } from '@/types/roles';
import { BULK_BATCH_SIZE, NOT_SPLIT } from '../../services/bulkBatches';
import { ACTION_LABEL, BULK_ACTIONS, type BulkAction, type BulkPreview } from './bulkActions';

type Props = {
  selectedCount: number;
  previews: Partial<Record<BulkAction, BulkPreview>>;
  loading: boolean;
  onPick: (action: BulkAction) => void;
  onClear: () => void;
  /**
   * "These are one conversation" — offered for 2+ selected. Not a server-previewed bulk action:
   * the merge endpoint decides eligibility itself, all or nothing, and the dialog says why.
   */
  onMerge?: () => void;
  /** The most tickets one merge accepts; above it Merge is not offered. */
  mergeMax?: number;
};

/**
 * The permission each never-split action needs (the same one its single-thread path asks for, e.g.
 * NewTicketButton). The "works on up to 100" line is about an action the agent could otherwise run;
 * to an agent without the permission it would describe a button they never get.
 */
const NOT_SPLIT_PERMISSION: Partial<Record<BulkAction, Permission>> = {
  create_ticket: Permission.CREATE_TICKETS,
};

export const BulkActionBar = ({
  selectedCount,
  previews,
  loading,
  onPick,
  onClear,
  onMerge,
  mergeMax = Number.POSITIVE_INFINITY,
}: Props) => {
  const { hasPermission } = usePermissions();
  if (selectedCount === 0) return null;

  // An action with no preview is one the server refused to describe — usually a permission this
  // agent does not hold. Not shown, rather than shown and then refused.
  const offered = BULK_ACTIONS.map((action) => ({ action, preview: previews[action] })).filter(
    (entry): entry is { action: BulkAction; preview: BulkPreview } =>
      entry.preview !== undefined && entry.preview.eligible.length > 0
  );

  // An action the app never splits (one ticket for the whole selection) is not offered over the
  // server's cap; the bar says why rather than leaving the agent to wonder where it went.
  const overCap =
    selectedCount > BULK_BATCH_SIZE
      ? BULK_ACTIONS.filter((action) => {
          const needs = NOT_SPLIT_PERMISSION[action];
          return NOT_SPLIT[action] !== undefined && needs !== undefined && hasPermission(needs);
        })
      : [];

  return (
    <div
      className="flex sticky bottom-0 z-20 flex-wrap gap-2 items-center px-3 py-2 rounded-lg border shadow-lg border-border bg-background"
      role="region"
      aria-label="Bulk actions"
    >
      <span className="text-sm font-semibold">{selectedCount} selected</span>

      <div className="flex flex-wrap flex-1 gap-1.5 items-center">
        {loading && offered.length === 0 ? (
          <span className="text-xs text-muted-foreground">Checking what can be done…</span>
        ) : offered.length === 0 ? (
          // Deliberately explicit: an empty bar would read as "nothing happened".
          <span className="text-xs text-muted-foreground">
            Nothing can be done to this selection
          </span>
        ) : (
          offered.map(({ action, preview }) => {
            const eligible = preview.eligible.length;
            const partial = eligible < selectedCount;
            return (
              <Button
                key={action}
                size="sm"
                variant={action === 'spam' ? 'outline' : 'secondary'}
                onClick={() => onPick(action)}
                title={
                  partial
                    ? `${eligible} of the ${selectedCount} selected can take this action`
                    : undefined
                }
              >
                {ACTION_LABEL[action]}
                {partial && (
                  <span className="ml-1.5 font-mono text-xs text-muted-foreground">
                    {eligible} of {selectedCount}
                  </span>
                )}
              </Button>
            );
          })
        )}
        {overCap.map((action) => (
          <span key={action} className="text-xs text-muted-foreground">
            {ACTION_LABEL[action]} works on up to {BULK_BATCH_SIZE} threads
          </span>
        ))}
      </div>

      {onMerge && selectedCount >= 2 && selectedCount <= mergeMax && (
        <Button size="sm" variant="secondary" onClick={onMerge}>
          Merge
        </Button>
      )}

      <Button size="sm" variant="ghost" onClick={onClear} aria-label="Clear selection">
        <X className="w-4 h-4" />
      </Button>
    </div>
  );
};
