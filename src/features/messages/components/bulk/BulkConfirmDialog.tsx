/**
 * The step between picking an action and running it.
 *
 * Its job is the promise the whole feature rests on: the agent sees what WILL happen and what
 * will NOT, with a reason per skipped thread, before anything is written. "12 of 15" with the
 * other three explained — never "12 threads updated" after the fact.
 */
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog';
import { Input } from '@/components/ui/Input';
import { Progress } from '@/components/ui/Progress';
import { Select } from '@/components/ui/Select';
import {
  assignmentService,
  MENTORS_SECTION,
  type AssignableUser,
} from '@/services/assignment.service';
import {
  ACTION_LABEL,
  confirmSentence,
  describeScope,
  groupRefusals,
  NEEDS_INPUT,
  type BulkAction,
  type BulkPreview,
} from './bulkActions';
import { userFullName } from '@/lib/userName';
import type { BulkBatchProgress } from '../../stores/bulkBatchRunStore';

/** The picker's "Nobody (unassign)" option. */
const UNASSIGN = 'unassign';

export type BulkConfirmValues = {
  title?: string;
  trainFilter?: boolean;
  assigneeId?: number | null;
};

type Props = {
  open: boolean;
  action: BulkAction | null;
  preview: BulkPreview | null;
  selectedCount: number;
  running: boolean;
  /** Thread presence: "2 of 8 threads have someone writing a reply — continue?", or null. */
  writingNote?: string | null;
  /** A selection over 100 being sent in batches: which batch, and how many threads are done. */
  batchProgress?: BulkBatchProgress | null;
  onOpenChange: (open: boolean) => void;
  onConfirm: (values: BulkConfirmValues) => void;
};

export const BulkConfirmDialog = ({
  open,
  action,
  preview,
  selectedCount,
  running,
  writingNote = null,
  batchProgress = null,
  onOpenChange,
  onConfirm,
}: Props) => {
  const [title, setTitle] = useState('');
  const [trainFilter, setTrainFilter] = useState(false);
  // A person's id, `UNASSIGN` (clear the assignee), or null while nothing is chosen.
  const [assigneeId, setAssigneeId] = useState<number | typeof UNASSIGN | null>(null);
  const [assignable, setAssignable] = useState<AssignableUser[]>([]);
  // An empty list meant three different things — still loading, nobody to assign, the request
  // failed — and all three rendered as a picker holding only its placeholder, with no word why.
  const [assignableState, setAssignableState] = useState<'loading' | 'loaded' | 'failed'>(
    'loading'
  );

  // Fresh every time it opens: a title typed for one ticket must not survive into the next one,
  // and "teach the filter" is a decision per run, never a sticky preference.
  useEffect(() => {
    if (open) {
      setTitle('');
      setTrainFilter(false);
      setAssigneeId(null);
    }
  }, [open]);

  // Only when the run needs one. Loading the org's agents for every confirm would be a request
  // per dialog open, for a list most actions never show.
  useEffect(() => {
    if (!open || action === null || NEEDS_INPUT[action] !== 'assignee') return;
    let cancelled = false;
    setAssignableState('loading');
    void assignmentService
      .getAssignableUsers()
      .then((users) => {
        if (cancelled) return;
        setAssignable(users);
        setAssignableState('loaded');
      })
      .catch(() => {
        // Leave the list empty: the confirm button stays disabled, which is the honest state —
        // better than an enabled button that would silently clear every assignee.
        if (cancelled) return;
        setAssignable([]);
        setAssignableState('failed');
      });
    return () => {
      cancelled = true;
    };
  }, [open, action]);

  if (!action) return null;

  const eligible = preview?.eligible.length ?? 0;
  const alsoInTicket = preview?.alsoInTicket?.length ?? 0;
  const refusals = groupRefusals(preview?.refused ?? []);
  const needsTitle = NEEDS_INPUT[action] === 'title';
  const needsAssignee = NEEDS_INPUT[action] === 'assignee';
  // ⛔ An assign run with nobody chosen would CLEAR the assignee on every selected thread.
  // Nothing in the flow says that is what the agent meant, so it cannot be the default — clearing
  // is its own option ("Nobody (unassign)"), picked like a person.
  const unassigning = needsAssignee && assigneeId === UNASSIGN;
  const canRun =
    eligible > 0 &&
    (!needsTitle || title.trim().length > 0) &&
    (!needsAssignee || assigneeId !== null);

  return (
    // ⛔ While a run works, a close request (Esc, a click on the overlay) is ignored, like the
    // disabled Cancel: closing would hide the run's progress while it goes on for minutes, and
    // the agent could not see it end.
    <Dialog
      open={open}
      onOpenChange={(next) => (next || !running ? onOpenChange(next) : undefined)}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{ACTION_LABEL[action]}</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <p className="text-sm text-foreground">
            {eligible === 0
              ? 'None of the selected threads can take this action.'
              : unassigning
                ? `This will unassign ${describeScope(eligible, selectedCount)}.`
                : confirmSentence(action, eligible, selectedCount)}
          </p>

          {writingNote && eligible > 0 && (
            <p className="text-sm font-medium text-warning">{writingNote}</p>
          )}

          {refusals.length > 0 && (
            <div className="p-3 rounded-md border border-border bg-muted/40">
              <p className="mb-1.5 text-xs font-semibold text-muted-foreground">
                {/* Named, never a silent skip — that is the whole contract (plan A2). */}
                Not included:
              </p>
              <ul className="space-y-1 text-xs text-muted-foreground">
                {refusals.map((entry) => (
                  <li key={entry.reason}>
                    <span className="font-mono">{entry.count}</span> {entry.text}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {needsTitle && (
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-foreground" htmlFor="bulk-ticket-title">
                Ticket name
              </label>
              <Input
                id="bulk-ticket-title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="What these threads are about"
                maxLength={500}
              />
              <p className="text-xs text-muted-foreground">
                One ticket will cover {eligible === 1 ? 'this thread' : `these ${eligible} threads`}
                .
              </p>
              {alsoInTicket > 0 && (
                <p className="text-xs text-muted-foreground">
                  {alsoInTicket === 1
                    ? '1 of them is already on another ticket — it will be on both.'
                    : `${alsoInTicket} of them are already on another ticket — they will be on both.`}
                </p>
              )}
            </div>
          )}

          {needsAssignee && (
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-foreground" htmlFor="bulk-assignee">
                Assign to
              </label>
              <Select
                id="bulk-assignee"
                className="w-full"
                placeholder="Choose a person…"
                value={assigneeId !== null ? String(assigneeId) : ''}
                onChange={(value) =>
                  setAssigneeId(value === UNASSIGN ? UNASSIGN : value ? Number(value) : null)
                }
                options={[
                  // Clearing needs no list of people, so it is offered even when that list is
                  // empty or failed to load.
                  { value: UNASSIGN, label: 'Nobody (unassign)' },
                  ...assignable.map((user) => ({
                    value: String(user.id),
                    label: userFullName(user),
                    // Mentors (1.1.330): pickable, in their own section after the working agents.
                    group: user.isMentor ? MENTORS_SECTION : undefined,
                  })),
                ]}
              />
              {assignableState === 'loaded' && assignable.length === 0 && (
                <p className="text-xs text-muted-foreground">
                  No one in this workspace can be assigned threads.
                </p>
              )}
              {assignableState === 'failed' && (
                <p className="text-xs text-destructive">
                  Could not load the people you can assign. Nothing was changed.
                </p>
              )}
            </div>
          )}

          {action === 'spam' && (
            <label className="flex gap-2 items-start text-sm cursor-pointer">
              <Checkbox
                checked={trainFilter}
                onChange={(event) => setTrainFilter(event.target.checked)}
              />
              <span>
                Teach the spam filter from these senders
                <span className="block text-xs text-muted-foreground">
                  Leave this off when the selection mixes different senders — one mislabel would
                  teach a rule.
                </span>
              </span>
            </label>
          )}
        </div>

        {running && batchProgress?.action === action && (
          <div className="space-y-1" role="status" aria-live="polite">
            <Progress
              value={batchProgress.done}
              max={Math.max(batchProgress.total, 1)}
              aria-label={`${ACTION_LABEL[action]} progress`}
            />
            <p className="text-xs text-muted-foreground">
              Batch {batchProgress.batch} of {batchProgress.of} · {batchProgress.done} of{' '}
              {batchProgress.total} threads done
            </p>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={running}>
            Cancel
          </Button>
          <Button
            onClick={() =>
              onConfirm({
                title: title.trim() || undefined,
                trainFilter,
                // The bulk API clears the assignee on null (`assigneeId: null`).
                assigneeId: assigneeId === UNASSIGN ? null : assigneeId,
              })
            }
            disabled={!canRun || running}
          >
            {running
              ? 'Working…'
              : `${unassigning ? 'Unassign' : ACTION_LABEL[action]}${eligible > 0 ? ` ${eligible}` : ''}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
