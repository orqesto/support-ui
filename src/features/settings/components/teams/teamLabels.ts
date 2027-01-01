import type { AiChoice, TeamRole } from '../../services/teamBuilder.service';
import { settingsSectionInfo } from '@/lib/settingsMap';

/** Plain-language names for the team roles. */
export const TEAM_ROLE_LABELS: Record<TeamRole, string> = {
  generalRules: 'General rules',
  billingExtraction: 'Billing details',
  receivesPromotional: 'Promotional mail',
  analysisPreferred: 'Preferred for analysis',
  intentRouted: 'Routed by intent',
};

const section = (tab: string, id: string): string => settingsSectionInfo(tab, id).label;

/**
 * Names of the rule families on the team page. Where a family is also a section of workspace
 * Settings it carries that section's name, read from the Settings map, so the same thing has one
 * name in both places. The rest have no Settings section and keep their own name. The platform
 * rule library (console) keeps its short flow names: `FLOW_LABELS` in `features/rule-library`.
 */
export const TEAM_FLOW_LABELS: Record<string, string> = {
  spam: section('rules', 'spam'),
  detection: section('rules', 'detection'),
  categories: section('organization', 'categories'),
  prompts: section('ai', 'prompts'),
  contradiction: 'Contradiction',
  kb_detection: 'KB detection',
  priority: section('rules', 'priority'),
  response: 'Response',
  routing: section('rules', 'routing'),
  sla: section('organization', 'sla-config'),
  auto_reply: section('replies', 'auto-reply'),
  capability: 'Capability',
};

/** Shown for a team made from a preset (`notice: 'rules_only_until_traffic'`). */
export const NEW_TEAM_NOTICE_TEXT =
  'This team starts with rules only. It learns from real mail once threads reach it.';

/** Shown for the warning `NO_ROUTING_RULES`. */
export const NO_ROUTING_RULES_TEXT =
  'No routing rules came with it, so no mail reaches this team yet. Add routing rules from the library, or move threads to it by hand.';

/** "<Role> is held by <Team>. Move it to this team?" */
export const rolesHeldText = (roleLabel: string, teamName: string): string =>
  `${roleLabel} is held by ${teamName}. Move it to this team?`;

export const ROLES_HELD_MOVE_LABEL = 'Move it here';
export const ROLES_HELD_KEEP_LABEL = 'Keep it there';

export const NAME_MAX = 100;
export const DESCRIPTION_MAX = 500;
/** How much of the description the AI reads. */
export const DESCRIPTION_AI_READS = 400;
/** The backend links a team with no routing rule to a mailbox only from this length on (trimmed). */
export const DESCRIPTION_MIN_TO_LINK = 10;
export const MAX_EXAMPLES = 3;
export const EXAMPLE_MAX = 1000;

/** What the admin typed, as the backend takes it: trimmed, no empty ones, no duplicates. */
export const cleanExamples = (texts: string[]): string[] => [
  ...new Set(texts.map((text) => text.trim()).filter((text) => text.length > 0)),
];

/** The AI places new email when it arrives. Not said counts as no. */
export const aiPlacesNewMail = (ai: AiChoice | null): boolean =>
  ai !== null && ai.atSave && ai.aiAvailable;

/** Said under a text that is longer than the AI reads. */
export const aiReadsText = (count: number): string =>
  `The AI reads the first ${count} characters. The rest is kept for people.`;

/** What the page says about the AI; null = nothing to say. */
export const aiChoiceOffText = (ai: AiChoice | null): string | null => {
  if (ai === null || aiPlacesNewMail(ai)) return null;
  if (!ai.aiAvailable) {
    return 'AI is not available here, so this team gets mail only through its rules, or when someone moves it. Add rules under Advanced.';
  }
  return ai.waitingMail
    ? 'AI team choice for new email is off here. The AI looks only at mail that waits in Needs routing. Add rules under Advanced.'
    : 'AI team choice for new email is off here, so this team gets mail only through its rules, or when someone moves it. Add rules under Advanced.';
};

const MAX_NAMES = 3;

/** Shown for the ticked mailboxes whose mail all goes to one team today. */
export const singleTeamText = (names: string[], aiOn: boolean): string => {
  const more = names.length - MAX_NAMES;
  const shown = names.slice(0, MAX_NAMES).join(', ') + (more > 0 ? ` and ${more} more` : '');
  const one = names.length === 1;
  return [
    `${names.length} ticked ${one ? 'mailbox sends' : 'mailboxes send'} all mail to one team today (${shown}).`,
    `Adding this team means ${one ? 'its' : 'their'} mail is sorted between the teams.`,
    ...(aiOn ? [] : ['Mail that matches neither may wait in Needs routing.']),
  ].join(' ');
};

/** Why single-team mailboxes start unticked. */
export const singleTeamUntickedText = (aiKnown: boolean): string =>
  `Mailboxes that send all mail to one team are not ticked${
    aiKnown ? ', because AI is not sorting new mail here' : ''
  }. Tick one to share it with this team.`;

/** At most `max` long, with no emoji cut in half. */
export const cutText = (text: string, max: number): string =>
  text.length <= max ? text : text.slice(0, max).replace(/[\uD800-\uDBFF]$/, '');

/** In place of NO_ROUTING_RULES_TEXT, for a team the AI can choose by its description. */
export const DESCRIPTION_ONLY_TEXT =
  'This team has no routing rules. It gets mail the AI team choice sends to it, when that is on, or mail your agents move to it.';

export const ALL_SWITCHED_OFF_TEXT =
  'Every ticked mailbox is switched off, so this team will get no new mail until one is on.';

/** DESCRIPTION_ONLY_TEXT where the page knows the AI's state; `live` = a ticked mailbox is on. */
export const descriptionOnlyText = (ai: AiChoice | null, live: boolean): string => {
  if (ai === null) return DESCRIPTION_ONLY_TEXT;
  const noRules = 'This team has no routing rules.';
  if (aiPlacesNewMail(ai)) {
    return `${noRules} AI team choice is on${live ? ', so this team can start getting mail' : ''}.`;
  }
  if (ai.waitingMail && ai.aiAvailable) {
    return `${noRules} AI team choice for new email is off here. The AI looks only at mail that waits in Needs routing.`;
  }
  const why = ai.aiAvailable ? 'AI team choice is off here' : 'AI is not available here';
  return `This team has no routing rules and ${why}, so it gets mail only when someone moves it to the team. Add routing rules on its page.`;
};

/** For a described team that takes mail from no mailbox. */
export const NO_MAILBOX_TEXT =
  'This team has no mailbox, so no new mail reaches it. Link a mailbox to it, or move mail to it by hand.';

/** For a mailbox unticked on a saved team; adding it back later makes a new link. */
export const removedMailboxText = (mailbox: string, repliesWereOff: boolean): string =>
  `New mail to ${mailbox} will no longer reach this team.${
    repliesWereOff ? ' If you add it back later, automatic replies may be on there again.' : ''
  }`;
