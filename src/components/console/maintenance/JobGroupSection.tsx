import { useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import type { MaintenanceJob } from '@/services/maintenance.service';
import type { GroupedJobs } from './jobGroups';

/**
 * One group of jobs. Closed until opened, unless the group is one a person must see or one of its
 * jobs is off or failed: the header then says so and the group starts open.
 */
export const JobGroupSection = ({
  entry,
  children,
}: {
  entry: GroupedJobs<MaintenanceJob>;
  children: ReactNode;
}) => {
  const { group, jobs, off, failed } = entry;
  const [open, setOpen] = useState(group.alwaysOpen === true || off > 0 || failed > 0);
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <section
      data-testid={`job-group-${group.id}`}
      className="border-b border-border last:border-b-0"
    >
      <div className="flex flex-wrap gap-2 items-center py-2">
        <Button
          size="sm"
          variant="ghost"
          aria-expanded={open}
          aria-controls={`job-group-list-${group.id}`}
          onClick={() => setOpen((was) => !was)}
        >
          <Chevron className="mr-1 w-4 h-4" />
          {group.title}
        </Button>
        <span className="text-sm text-muted-foreground">
          {jobs.length} {jobs.length === 1 ? 'job' : 'jobs'}
        </span>
        {off > 0 && (
          <Badge variant="warning" size="sm">
            {off} off
          </Badge>
        )}
        {failed > 0 && (
          <Badge variant="danger" size="sm">
            {failed} failed
          </Badge>
        )}
        <span className="text-sm text-muted-foreground basis-full sm:basis-auto">
          {group.about}
        </span>
      </div>
      <ul id={`job-group-list-${group.id}`} hidden={!open}>
        {children}
      </ul>
    </section>
  );
};
