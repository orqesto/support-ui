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
  finishedRows,
}: {
  entry: GroupedJobs<MaintenanceJob>;
  /** The rows of the jobs still to look at. */
  children: ReactNode;
  /** The rows of the finished jobs, shown when their line is opened. */
  finishedRows?: ReactNode;
}) => {
  const { group, jobs, off, failed, finished } = entry;
  const [showFinished, setShowFinished] = useState(false);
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
        {finished.length > 0 && (
          <Badge variant="success" size="sm">
            {finished.length} finished
          </Badge>
        )}
        <span className="text-sm text-muted-foreground basis-full sm:basis-auto">
          {group.about}
        </span>
      </div>
      <ul id={`job-group-list-${group.id}`} hidden={!open}>
        {children}
        {finished.length > 0 && (
          <li data-testid={`job-group-finished-${group.id}`} className="py-2">
            <div className="flex flex-wrap gap-2 items-center text-sm">
              <span className="font-medium">Finished ({finished.length})</span>
              <span className="text-muted-foreground min-w-0 break-words">
                {finished.map((job) => job.label).join(' · ')}
              </span>
              <Button
                size="sm"
                variant="ghost"
                aria-expanded={showFinished}
                aria-controls={`job-group-finished-list-${group.id}`}
                onClick={() => setShowFinished((was) => !was)}
              >
                {showFinished ? 'Hide details' : 'Show details'}
              </Button>
            </div>
            <ul id={`job-group-finished-list-${group.id}`} hidden={!showFinished}>
              {finishedRows}
            </ul>
          </li>
        )}
      </ul>
    </section>
  );
};
