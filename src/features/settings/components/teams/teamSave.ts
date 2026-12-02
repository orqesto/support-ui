import { departmentService } from '@/services/department.service';
import { getApiErrorMessage, getErrorBody, getErrorStatus } from '@/lib/errorMessages';
import { teamBuilderService } from '../../services/teamBuilder.service';
import { DESCRIPTION_MIN_TO_LINK } from './teamLabels';

/** The team's own fields that changed, as the backend takes them. */
export type TeamPatch = { name?: string; description?: string; exampleMessages?: string[] };

const FIELD_LABELS: Record<keyof TeamPatch, string> = {
  name: 'team name',
  description: 'What does it handle?',
  exampleMessages: 'example emails',
};

const REFUSALS: Record<string, string> = {
  MAILBOX_NEEDS_TEAM:
    'This team is the only active team or the default team of a mailbox you unticked. Choose another default team in the mailbox settings first.',
  DEFAULT_TEAM_NEEDS_MAILBOX: 'The default team needs at least one mailbox.',
  TEAM_NEEDS_RULE_OR_DESCRIPTION: `A team with a mailbox needs a description (at least ${DESCRIPTION_MIN_TO_LINK} characters) or a routing rule. To empty the description, take away its mailboxes and save that first.`,
  PLAN_TEAM_LIMIT:
    'The workspace has more teams switched on than its plan allows, so no mailbox can be added.',
  TEAMS_SWITCHED_OFF: 'Teams are switched off in this workspace.',
  TEAM_INACTIVE: 'This team is switched off.',
  TEAM_NAME_TAKEN: 'A team with this name already exists. Choose another name.',
};

const reasonOf = (err: unknown): string => {
  const code = getErrorBody(err)?.code;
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

export type TeamSaveResult = {
  fieldsSaved: boolean;
  mailboxesSaved: boolean;
  error: string | null;
};

/**
 * Saves the fields, then the mailboxes (a mailbox may need the new description). A failed first
 * call sends no second one. `error` says exactly what was and was not saved.
 */
export const saveTeam = async (
  teamId: number,
  patch: TeamPatch,
  mailboxIds: number[] | null
): Promise<TeamSaveResult> => {
  const labels = (Object.keys(patch) as (keyof TeamPatch)[]).map((key) => FIELD_LABELS[key]);
  const fields = labels.join(', ');
  if (labels.length > 0) {
    try {
      await departmentService.update(teamId, patch);
    } catch (err) {
      const rest = mailboxIds ? ' Not saved: mailboxes.' : '';
      const error = isRefusal(err)
        ? `Nothing was saved. ${reasonOf(err)}`
        : `${unclear(fields)}${rest}`;
      return { fieldsSaved: false, mailboxesSaved: false, error };
    }
  }
  if (mailboxIds) {
    try {
      await teamBuilderService.setMailboxes(teamId, mailboxIds);
    } catch (err) {
      const saved = labels.length > 0 ? `Saved: ${fields}. ` : '';
      const refusedText = saved ? `${saved}Not saved: mailboxes.` : 'Nothing was saved.';
      const error = isRefusal(err)
        ? `${refusedText} ${reasonOf(err)}`
        : `${saved}${unclear('mailboxes')}`;
      return { fieldsSaved: labels.length > 0, mailboxesSaved: false, error };
    }
  }
  return { fieldsSaved: labels.length > 0, mailboxesSaved: mailboxIds !== null, error: null };
};
