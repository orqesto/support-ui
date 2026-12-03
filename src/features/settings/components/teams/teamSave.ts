import { departmentService } from '@/services/department.service';
import { getApiErrorMessage, getErrorBody, getErrorStatus } from '@/lib/errorMessages';
import { teamBuilderService } from '../../services/teamBuilder.service';
import { DESCRIPTION_MIN_TO_LINK } from './teamLabels';

/** The team's own fields that changed, as the backend takes them. */
export type TeamPatch = { name?: string; description?: string; exampleMessages?: string[] };

type Part = 'fields' | 'mailboxes';

const FIELD_LABELS: Record<keyof TeamPatch, string> = {
  name: 'team name',
  description: '"What does it handle?"',
  exampleMessages: 'example emails',
};

const REFUSALS: Record<string, string> = {
  MAILBOX_NEEDS_TEAM:
    'This team is the only active team or the default team of a mailbox you unticked. Choose another default team in the mailbox settings first.',
  DEFAULT_TEAM_NEEDS_MAILBOX: 'The default team needs at least one mailbox.',
  // The mailboxes' own call; the fields' call has NEEDS_DESCRIPTION.
  TEAM_NEEDS_RULE_OR_DESCRIPTION: `To add a mailbox, describe what this team handles (at least ${DESCRIPTION_MIN_TO_LINK} characters) or give it a routing rule.`,
  PLAN_TEAM_LIMIT:
    'The workspace has more teams switched on than its plan allows, so no mailbox can be added.',
  TEAMS_SWITCHED_OFF: 'Teams are switched off in this workspace.',
  TEAM_INACTIVE: 'This team is switched off.',
  TEAM_NAME_TAKEN: 'A team with this name already exists. Choose another name.',
};

const NEEDS_DESCRIPTION = `A team with a mailbox or a chat channel needs a description (at least ${DESCRIPTION_MIN_TO_LINK} characters) or a routing rule.`;
const NO_LIST = 'could not be loaded, so they were not changed. Try again.';

const reasonOf = (err: unknown, part: Part): string => {
  const code = getErrorBody(err)?.code;
  if (part === 'fields' && code === 'TEAM_NEEDS_RULE_OR_DESCRIPTION') return NEEDS_DESCRIPTION;
  const known = typeof code === 'string' && Object.hasOwn(REFUSALS, code) ? REFUSALS[code] : null;
  return known ?? getApiErrorMessage(err) ?? 'Try again.';
};

/** A refusal (4xx) wrote nothing; after any other failure nobody knows. */
const isRefusal = (err: unknown): boolean => {
  const status = getErrorStatus(err) ?? 0;
  return status >= 400 && status < 500;
};

const unclear = (what: string): string =>
  `The answer for ${what} did not arrive, so it may or may not be saved. Save again to be sure.`;

/** The mailboxes as they are now could not be read, so nothing was sent. */
class MailboxListError extends Error {}

export type TeamSaveResult = {
  fieldsSaved: boolean;
  /** The ids saved; null = not saved. */
  mailboxIds: number[] | null;
  /** The call went out, whatever came back. */
  mailboxesSent: boolean;
  error: string | null;
};

const failureText = (err: unknown, part: Part, done: string[], now: string, rest: string[]) => {
  const saved = done.length > 0 ? `Saved: ${done.join(', ')}. ` : '';
  const listFailed = err instanceof MailboxListError;
  if (!listFailed && !isRefusal(err)) {
    return `${saved}${unclear(now)}${rest.length > 0 ? ` Not saved: ${rest.join(', ')}.` : ''}`;
  }
  const notSaved = saved ? `${saved}Not saved: ${now}.` : 'Nothing was saved.';
  if (!listFailed) return `${notSaved} ${reasonOf(err, part)}`;
  return `${notSaved} ${saved ? 'Their list' : 'The list of mailboxes'} ${NO_LIST}`;
};

/**
 * Saves the fields and the mailboxes; a failed call sends no second one. `error` says exactly what
 * was and was not saved. Fields go first (a new mailbox may need the new description), unless
 * `mailboxesFirst`: a description can be emptied only once the team has no mailbox.
 */
export const saveTeam = async (
  teamId: number,
  patch: TeamPatch,
  /** Reads the list as it is now and applies the ticks; null = the mailboxes did not change. */
  wantedMailboxes: (() => Promise<number[]>) | null,
  mailboxesFirst: boolean
): Promise<TeamSaveResult> => {
  const result: TeamSaveResult = {
    fieldsSaved: false,
    mailboxIds: null,
    mailboxesSent: false,
    error: null,
  };
  const labels = (Object.keys(patch) as (keyof TeamPatch)[]).map((key) => FIELD_LABELS[key]);
  const steps: { part: Part; label: string; send: () => Promise<void> }[] = [];
  if (labels.length > 0) {
    const send = async () => {
      await departmentService.update(teamId, patch);
      result.fieldsSaved = true;
    };
    steps.push({ part: 'fields', label: labels.join(', '), send });
  }
  if (wantedMailboxes) {
    const send = async () => {
      const ids = await wantedMailboxes().catch(() => {
        throw new MailboxListError();
      });
      result.mailboxesSent = true;
      await teamBuilderService.setMailboxes(teamId, ids);
      result.mailboxIds = ids;
    };
    steps.push({ part: 'mailboxes', label: 'mailboxes', send });
  }
  if (mailboxesFirst) steps.reverse();
  const done: string[] = [];
  for (const [at, { part, label, send }] of steps.entries()) {
    try {
      // One after the other: the second call depends on the first.
      await send();
      done.push(label);
    } catch (err) {
      const rest = steps.slice(at + 1).map((step) => step.label);
      result.error = failureText(err, part, done, label, rest);
      break;
    }
  }
  return result;
};
