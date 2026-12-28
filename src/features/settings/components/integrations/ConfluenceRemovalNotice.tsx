import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { toast } from '@/lib/toast';
import {
  integrationsService,
  type ConfluenceRemovalNotice as Notice,
} from '@/services/integrations.service';

const pages = (count: number) => `${count} page${count === 1 ? '' : 's'}`;

/** What syncs removed, one sentence per reason. */
const removalSentences = ({ missing, moved, notBack }: Notice): string[] => [
  ...(missing > 0
    ? [`${pages(missing)} removed from the Knowledge Base: not found in Confluence.`]
    : []),
  ...(moved > 0
    ? [`${pages(moved)} removed: archived, deleted or moved out of the selected folder.`]
    : []),
  ...(notBack > 0
    ? [
        `${pages(notBack)} did not come back when the source was switched on: not found in Confluence.`,
      ]
    : []),
];

/** Says which pages syncs removed, until somebody dismisses it. Nothing on an older backend. */
export const ConfluenceRemovalNotice = ({
  integrationId,
  notice,
  onDismissed,
}: {
  integrationId: number;
  notice?: Notice | null;
  onDismissed: () => Promise<void> | void;
}) => {
  const [busy, setBusy] = useState(false);
  if (!notice) return null;
  const dismiss = async () => {
    setBusy(true);
    try {
      await integrationsService.dismissConfluenceRemovalNotice(integrationId, notice.until);
      await onDismissed();
    } catch (error) {
      toast.failure('dismiss the notice', error);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-wrap gap-x-2 items-center mt-1 text-xs text-warning">
      <span>
        Since {new Date(notice.since).toLocaleDateString()}: {removalSentences(notice).join(' ')}
      </span>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => void dismiss()}
        isLoading={busy}
        aria-label="Dismiss the notice about removed pages"
      >
        Dismiss
      </Button>
    </div>
  );
};
