import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Checkbox } from '@/components/ui/Checkbox';
import { Spinner } from '@/components/ui/Spinner';
import type { MailboxOption, TeamMailbox } from '../../services/teamBuilder.service';
import { singleTeamText, singleTeamUntickedText } from './teamLabels';

type Props = {
  mailboxes: (MailboxOption & Partial<TeamMailbox>)[];
  ticked: number[];
  /** The AI places new email here. */
  aiOn: boolean;
  /** Whether the server said if it does. */
  aiKnown: boolean;
  /** The team exists already; a mailbox it is linked to is shared already. */
  savedTeam?: boolean;
  /** Started unticked by the page, and not touched by the admin since. */
  leftOut?: number[];
  onChange: (next: number[]) => void;
  loading: boolean;
  failed: boolean;
  /** Loading again after a failure. */
  reloading: boolean;
  onRetry: () => void;
};

const SINGLE_TEAM_ID = 'team-mailboxes-single';

const warningOf = (mailboxes: MailboxOption[], ticked: number[]): string | null => {
  if (mailboxes.length === 0) {
    return 'This workspace has no mailbox yet, so this team will get no new mail.';
  }
  if (ticked.length === 0) return 'No mailbox is ticked, so this team will get no new mail.';
  const live = mailboxes.some((one) => one.enabled && ticked.includes(one.id));
  return live
    ? null
    : 'Every ticked mailbox is switched off, so this team will get no new mail until one is on.';
};

/** Which mailboxes the team takes mail from, with a warning when no mail can reach it. */
export const MailboxPicker = ({
  mailboxes,
  ticked,
  aiOn,
  aiKnown,
  savedTeam = false,
  leftOut = [],
  onChange,
  loading,
  failed,
  reloading,
  onRetry,
}: Props) => {
  const warning = loading || failed ? null : warningOf(mailboxes, ticked);
  const single = mailboxes.filter((one) => one.enabled && one.activeTeams === 1 && !one.linked);
  const singleTicked = single.filter((one) => ticked.includes(one.id));
  const singleLeftOut =
    !aiOn && single.some((one) => leftOut.includes(one.id) && !ticked.includes(one.id));
  return (
    <div role="group" aria-labelledby="team-mailboxes-title" className="space-y-2">
      <h3 id="team-mailboxes-title" className="text-sm font-medium">
        Mailboxes
      </h3>
      {loading && !reloading && <Spinner />}
      {(failed || reloading) && (
        <Alert variant="danger">
          <p>
            {savedTeam
              ? 'The mailboxes could not be loaded. You can still save the rest; the mailboxes stay as they are.'
              : 'The mailboxes could not be loaded. You can still create the team; it will get no new mail until you link a mailbox.'}
          </p>
          <Button
            variant="outline"
            size="sm"
            className="mt-2"
            onClick={onRetry}
            isLoading={reloading}
            aria-label="Load mailboxes again"
          >
            Load mailboxes again
          </Button>
        </Alert>
      )}
      {mailboxes.length > 1 && (
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            aria-label="Tick all mailboxes"
            onClick={() => onChange(mailboxes.map((one) => one.id))}
          >
            Tick all
          </Button>
          <Button
            variant="outline"
            size="sm"
            aria-label="Untick all mailboxes"
            onClick={() => onChange([])}
          >
            Untick all
          </Button>
        </div>
      )}
      {mailboxes.map((one) => (
        <Checkbox
          key={one.id}
          aria-describedby={singleTicked.includes(one) ? SINGLE_TEAM_ID : undefined}
          checked={ticked.includes(one.id)}
          onChange={(event) =>
            onChange(
              event.target.checked
                ? [...ticked, one.id]
                : ticked.filter((mailboxId) => mailboxId !== one.id)
            )
          }
          label={
            <span className="inline-flex flex-wrap gap-2 items-center break-all">
              {one.label}
              {!one.enabled && <Badge variant="secondary">Switched off</Badge>}
            </span>
          }
        />
      ))}
      {/* Always in the page: a screen reader announces text that appears in it. */}
      <div aria-live="polite">
        {warning && (
          <Alert variant="warning" role="status">
            {warning}
          </Alert>
        )}
      </div>
      {singleLeftOut && (
        <p className="text-sm text-muted-foreground">{singleTeamUntickedText(aiKnown)}</p>
      )}
      {/* Not a live region: each tick would read it all again. The ticked boxes point at it. */}
      {singleTicked.length > 0 && (
        <Card
          id={SINGLE_TEAM_ID}
          className="p-4 break-words bg-warning-muted border-warning-line text-warning"
        >
          {singleTeamText(
            singleTicked.map((one) => one.label),
            aiOn
          )}
        </Card>
      )}
    </div>
  );
};
