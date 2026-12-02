import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { Spinner } from '@/components/ui/Spinner';
import type { MailboxOption } from '../../services/teamBuilder.service';
import { singleTeamText } from './teamLabels';

type Props = {
  mailboxes: MailboxOption[];
  ticked: number[];
  /** The AI places new email here. */
  aiOn: boolean;
  onChange: (next: number[]) => void;
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
};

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
  onChange,
  loading,
  failed,
  onRetry,
}: Props) => {
  const warning = loading || failed ? null : warningOf(mailboxes, ticked);
  return (
    <div role="group" aria-labelledby="team-mailboxes-title" className="space-y-2">
      <h3 id="team-mailboxes-title" className="text-sm font-medium">
        Mailboxes
      </h3>
      {loading && <Spinner />}
      {failed && (
        <Alert variant="danger">
          <p>
            The mailboxes could not be loaded. You can still create the team; it will get no new
            mail until you link a mailbox.
          </p>
          <Button variant="outline" size="sm" className="mt-2" onClick={onRetry}>
            Load mailboxes again
          </Button>
        </Alert>
      )}
      {mailboxes.map((one) => (
        <Checkbox
          key={one.id}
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
        {mailboxes
          .filter((one) => ticked.includes(one.id) && one.activeTeams === 1)
          .map((one) => (
            <Alert key={one.id} variant="warning" role="status" className="mt-2 break-words">
              {singleTeamText(one.label, aiOn)}
            </Alert>
          ))}
      </div>
    </div>
  );
};
