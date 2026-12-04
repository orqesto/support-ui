import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Activity } from 'lucide-react';
import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { DataTable, type ColumnDef } from '@/components/ui/DataTable';
import { Spinner } from '@/components/ui/Spinner';
import { apiErrorMessage } from '@/lib/apiError';
import {
  jobActivityService,
  type JobActivityReport,
  type JobActivityRow,
  type JobMode,
} from '@/services/jobActivity.service';

/**
 * Console → Maintenance: what each background job did. Read-only. A number nobody counts shows
 * "not known", never 0.
 */

const JOB_ACTIVITY_KEY = ['platform', 'maintenance', 'job-activity'] as const;

const MODE_LABEL: Record<JobMode, string> = {
  gated: 'Only when something changed',
  window: 'In the check window',
  backlog: 'Until its backlog is done',
  periodic: 'At fixed times',
  daily: 'Daily',
  startup: 'When the server starts',
};

const NOT_KNOWN = 'not known';
const count = (value: number | null): string => value?.toLocaleString() ?? NOT_KNOWN;
const time = (at: number | null, none = 'none recorded'): string =>
  at === null ? none : new Date(at).toLocaleString();

const PROBLEM_TEXT: Record<string, string> = {
  redis_silent: 'Redis did not answer in time.',
  redis_error: 'Redis refused the read.',
};

const finds = (row: JobActivityRow): string | null => {
  if (!row.backstopFoundWork || row.backstopWorkspaces === null) return null;
  const named = row.backstopWorkspaces.map(
    (entry) => `workspace ${entry.organizationId}: ${entry.count.toLocaleString()}`
  );
  const more = (row.backstopWorkspacesTotal ?? named.length) - named.length;
  return [...named, ...(more > 0 ? [`and ${more.toLocaleString()} more`] : [])].join(', ');
};

const COLUMNS: ColumnDef<JobActivityRow>[] = [
  {
    id: 'job',
    header: 'Job',
    sortValue: (row) => row.label,
    cell: (row) => (
      <div data-testid={`activity-${row.job}`}>
        <p className="text-foreground">{row.label}</p>
        {row.partOf && <p className="text-xs text-muted-foreground">part of {row.partOf}</p>}
        {row.record === 'unreadable' && (
          <Badge variant="warning" size="sm">
            Record not readable
          </Badge>
        )}
      </div>
    ),
  },
  {
    id: 'mode',
    header: 'Runs',
    sortValue: (row) => row.mode,
    cell: (row) => (row.mode ? MODE_LABEL[row.mode] : NOT_KNOWN),
  },
  {
    id: 'lastRun',
    header: 'Last run',
    sortValue: (row) => row.lastRunAt,
    cell: (row) => time(row.lastRunAt, row.record === 'unreadable' ? NOT_KNOWN : undefined),
  },
  {
    id: 'skips',
    header: 'Skipped (nothing new)',
    align: 'right',
    sortValue: (row) => row.skips,
    cell: (row) => count(row.skips),
  },
  {
    id: 'failedSkips',
    header: 'Skipped (look failed)',
    align: 'right',
    sortValue: (row) => row.failedSkips,
    cell: (row) => count(row.failedSkips),
  },
  {
    id: 'finds',
    header: 'Backstop found work',
    align: 'right',
    sortValue: (row) => row.backstopFoundWork,
    cell: (row) => (
      <div>
        <p className={row.backstopFoundWork ? 'text-warning' : undefined}>
          {count(row.backstopFoundWork)}
        </p>
        {finds(row) && <p className="text-xs text-muted-foreground">{finds(row)}</p>}
      </div>
    ),
  },
  {
    id: 'failedRuns',
    header: 'Failed runs',
    align: 'right',
    sortValue: (row) => row.failedRuns,
    cell: (row) => (
      <div>
        <p className={row.failedRuns ? 'text-destructive' : undefined}>{count(row.failedRuns)}</p>
        {row.lastFailedRunAt !== null && (
          <p className="text-xs text-muted-foreground">last {time(row.lastFailedRunAt)}</p>
        )}
      </div>
    ),
  },
  {
    id: 'since',
    header: 'Counted since',
    sortValue: (row) => row.countingSince,
    cell: (row) => time(row.countingSince, '—'),
  },
];

/** The causes: what keeps jobs or the login check asking the database. */
const Causes = ({ report }: { report: JobActivityReport }) => {
  const { unscopedWrites, mail, loginCache } = report;
  return (
    <dl className="space-y-3 text-sm">
      <div>
        <dt className="font-medium text-foreground">Writes that named no workspace</dt>
        <dd className="text-muted-foreground" data-testid="cause-writes">
          {unscopedWrites === null || unscopedWrites.writers === null
            ? NOT_KNOWN
            : unscopedWrites.writers.length === 0
              ? `None counted (since ${time(unscopedWrites.countingSince, NOT_KNOWN)}).`
              : `${unscopedWrites.writers
                  .map((entry) => `${entry.writer}: ${entry.marks.toLocaleString()}`)
                  .join(
                    ', '
                  )}${unscopedWrites.truncated ? ` (of ${count(unscopedWrites.total)} writers)` : ''}. Each makes every workspace’s jobs look once. Since ${time(unscopedWrites.countingSince, NOT_KNOWN)}.`}
        </dd>
      </div>
      <div>
        <dt className="font-medium text-foreground">Mailboxes that are always read in full</dt>
        <dd className="text-muted-foreground" data-testid="cause-mail">
          {mail === null
            ? NOT_KNOWN
            : `${count(mail.statusUnreliable)} now${mail.includesRemovedMailboxes ? ' (removed mailboxes included)' : ''}, ${count(mail.statusUnreliableEver)} so far. Spam folder: ${count(mail.spamSweepFailed)} failed checks, ${count(mail.spamGaveUp)} given up.`}
          {mail?.mailboxes?.map((box) => (
            <span key={`${box.organizationId}:${box.sourceId}`} className="block">
              Workspace {box.organizationId}, mailbox {box.sourceId}: until{' '}
              {time(box.flagEndsAt, NOT_KNOWN)}
            </span>
          ))}
        </dd>
      </div>
      <div>
        <dt className="font-medium text-foreground">Login checks</dt>
        <dd className="text-muted-foreground" data-testid="cause-login">
          {loginCache === null || loginCache.keptLonger === null
            ? NOT_KNOWN
            : loginCache.keptLonger
              ? 'Kept in memory between checks.'
              : 'Asked from the database more often than needed.'}
          {loginCache?.reasons?.map((reason) => (
            <span key={reason.code} className="block">
              Why: {reason.text}
              {reason.until !== null && ` (until ${time(reason.until)})`}
            </span>
          ))}
          {loginCache && loginCache.noted.length > 0 && (
            <span className="block">
              Seen so far:{' '}
              {loginCache.noted
                .map(
                  (entry) => `${entry.code.replaceAll('_', ' ')} ${entry.count.toLocaleString()}×`
                )
                .join(', ')}
            </span>
          )}
        </dd>
      </div>
    </dl>
  );
};

const Report = ({ report }: { report: JobActivityReport }) => {
  const [search, setSearch] = useState('');
  return (
    <div className="space-y-4">
      {!report.recordsAvailable && (
        <Alert variant="warning">
          The counts are not known right now.{' '}
          {PROBLEM_TEXT[report.recordsProblem ?? ''] ?? 'The records could not be read.'}
        </Alert>
      )}
      <DataTable
        rows={report.jobs}
        rowKey={(row) => row.job}
        columns={COLUMNS}
        pagination={{ mode: 'client', pageSize: 20 }}
        search={{
          value: search,
          onChange: setSearch,
          placeholder: 'Find a job',
          clientAccessor: (row) => [row.label, row.job, row.mode && MODE_LABEL[row.mode]],
        }}
        empty={{ message: 'The server lists no jobs.', filteredMessage: 'No job matches.' }}
      />
      <Causes report={report} />
    </div>
  );
};

export const JobActivityCard = () => {
  const query = useQuery({
    queryKey: JOB_ACTIVITY_KEY,
    queryFn: () => jobActivityService.get(),
    refetchInterval: 60_000,
    retry: false,
  });
  // An older backend: the table arrives with its next release, and the rest of the page works.
  if (query.data === null) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex gap-2 items-center">
          <Activity className="w-5 h-5 text-muted-foreground" />
          Background job activity
        </CardTitle>
        <CardDescription>
          &ldquo;Backstop found work&rdquo; counts how often the safety check found work that
          nothing had announced. How often that check runs is set in Platform Defaults → Mail import
          → Background jobs.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {query.isLoading && <Spinner size={24} />}
        {query.isError && (
          <Alert variant="danger" className="mb-3">
            <span className="flex flex-wrap gap-3 items-center">
              {apiErrorMessage(query.error, 'Could not load what the jobs did.')}
              <Button size="sm" variant="secondary" onClick={() => void query.refetch()}>
                Try again
              </Button>
            </span>
          </Alert>
        )}
        {query.data && <Report report={query.data} />}
      </CardContent>
    </Card>
  );
};
