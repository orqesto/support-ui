import { Badge } from '@/components/ui/Badge';
import type { KBEntry } from '@/features/kb/services/kb.service';

/**
 * Odly saved this entry as its copy without personal data (BE metadata.personalDataCleanedBy): the
 * reviewer checks that it reads right before approving. Shown wherever the AI-drafted mark is.
 */
export const KbCleanedByOdlyBadge = ({
  entry,
  className,
}: {
  entry: Pick<KBEntry, 'metadata'>;
  className?: string;
}) =>
  entry.metadata?.personalDataCleanedBy === 'odly' ? (
    <Badge
      variant="secondary"
      className={className}
      title="Odly removed the personal data from this answer — check it reads right before approving."
    >
      Cleaned by Odly
    </Badge>
  ) : null;
