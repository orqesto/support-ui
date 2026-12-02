import type { Option } from '@/components/ui/Select';
import type { Label } from '@/services/settings.service';

/**
 * Which labels may go on a thread or a ticket — the server's rule (labelService
 * `isLabelAssignable`), so a picker never offers a tick the server will refuse ("Label not found
 * or team mismatch"): a label with no teams is workspace-wide and fits anything; a team label
 * fits only an item of one of its teams; an item with no team takes only workspace-wide labels.
 *
 * `itemTeamId` is the item's REAL team: pass `null` for a thread still waiting to be routed. Its
 * stored team is only the first active team, standing in until someone chooses — the server would
 * accept that team's labels, but a label chosen for a team the thread may never go to is a wrong
 * label, so until the team is chosen only workspace-wide labels are offered.
 *
 * Returns the label's teams when it does NOT fit, `null` when it does. A label whose teams were
 * not sent (an older read) is left to the server.
 */
export const labelOutOfScope = (
  label: Pick<Label, 'departmentIds'>,
  itemTeamId: number | null | undefined
): number[] | null => {
  const teams = label.departmentIds;
  if (!teams || teams.length === 0) return null;
  if (itemTeamId !== null && itemTeamId !== undefined && teams.includes(itemTeamId)) return null;
  return teams;
};

/**
 * Whether "Create …" in a thread's or ticket's label picker can succeed — the server's rule
 * (labelController `resolveRequestedDepartments`). The new label is the item's team's (or
 * workspace-wide when the item has no team — or is a thread still waiting for one): an org admin
 * (or a global admin) may create either; anyone else only a label for a team they belong to, so
 * not for an item outside their teams and never a workspace-wide one ("You can only assign labels
 * to teams you belong to" / "Only admins can create org-wide labels").
 */
export const canCreateLabelFor = (
  itemTeamId: number | null | undefined,
  viewer: { isOrgAdmin: boolean; teamIds: readonly number[] | undefined }
): boolean =>
  viewer.isOrgAdmin ||
  (itemTeamId !== null && itemTeamId !== undefined && !!viewer.teamIds?.includes(itemTeamId));

/** Most team names a hint lists before "+N more". */
const MAX_NAMED_TEAMS = 3;

/**
 * "Only for Billing" / "Only for Billing, Sales" / "Only for A, B, C +2" — the label's own teams,
 * by name; a team the list does not know (inactive, or not loaded) counts as "another team".
 */
export const onlyForTeamsText = (
  teamIds: number[],
  teamName: (id: number) => string | undefined
): string => {
  const names = teamIds.map(teamName).filter((name): name is string => !!name);
  if (names.length === 0)
    return teamIds.length > 1 ? 'Only for other teams' : 'Only for another team';
  const shown = names.slice(0, MAX_NAMED_TEAMS);
  const more = teamIds.length - shown.length;
  return `Only for ${shown.join(', ')}${more > 0 ? ` +${more}` : ''}`;
};

/** Where an applied label comes from, on the reads that say (a thread's labels do). */
export type AppliedLabelSource = 'conversation' | 'ticket' | 'contact';

/**
 * Why an applied label cannot be removed HERE: a thread shows its contact's and its linked
 * ticket's labels too, and the thread's remove only takes off its own — the label would stay
 * (or the server refuses another team's). `null`: it is the thread's own label.
 */
export const inheritedLabelText = (source: AppliedLabelSource | undefined): string | null => {
  if (source === 'contact') return 'From the contact — change it on the contact';
  if (source === 'ticket') return 'From the linked ticket — change it on the ticket';
  return null;
};

/** The picker's short note for an inherited label (its chip's tooltip says the rest). */
const inheritedNote = (source: AppliedLabelSource | undefined): string | null => {
  if (source === 'contact') return 'Set on the contact';
  if (source === 'ticket') return 'Set on the linked ticket';
  return null;
};

/**
 * The picker rows for a thread's or a ticket's labels. A label that does not fit the item's team
 * is listed but disabled, with a note naming its team(s); one the item shows only through its
 * contact or ticket is disabled with a note saying where it comes from. A label already on the
 * item stays tickable (so it can be taken off) even when it no longer fits — after a move to
 * another team, say; the server decides that removal.
 */
export const labelPickerOptions = ({
  labels,
  itemTeamId,
  teamName,
  applied = [],
}: {
  labels: Label[];
  itemTeamId: number | null | undefined;
  teamName: (id: number) => string | undefined;
  applied?: (Pick<Label, 'id'> & { source?: AppliedLabelSource })[];
}): Option[] =>
  labels.map((label) => {
    const row: Option = { value: String(label.id), label: label.name, color: label.color };
    const onItem = applied.find((lbl) => lbl.id === label.id);
    const inherited = inheritedNote(onItem?.source);
    if (inherited) return { ...row, isDisabled: true, note: inherited };
    if (onItem) return row;
    const outside = labelOutOfScope(label, itemTeamId);
    return outside ? { ...row, isDisabled: true, note: onlyForTeamsText(outside, teamName) } : row;
  });
