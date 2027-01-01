/**
 * Settings → Auto-Reply: the settings' shape, the texts and the pure helpers of the card
 * (AutoReplyConfiguration.tsx). Moved out of the component file unchanged (2026-12-30), as the
 * first step of splitting it by section: nothing here renders or holds state.
 */
import type {
  AutoReplyMode,
  AutoReplyPartialAnswer,
  TeamSettingsChange,
} from '@/services/organization.service';
import { getErrorBody } from '@/lib/errorMessages';

export type Settings = {
  autoReplyEnabled?: boolean;
  /** Workspace: always set once loaded. Team: absent = same as the workspace. */
  autoReplyMode?: AutoReplyMode;
  autoReplyRequestMissingInfo?: boolean;
  autoReplySuggestSolutions?: boolean;
  autoReplyHighConfidenceThreshold?: number;
  /** Workspace: always set once loaded. Team: absent = same as the workspace. */
  autoReplyPartialAnswer?: AutoReplyPartialAnswer;
  /** Workspace only: the built-in amount rule (off unless switched on). */
  autoReplyDoseRule?: boolean;
  /** Workspace only: "Hold automatic replies that contain…" (none by default). */
  autoReplyHoldPhrases?: string[];
  escalationPhrases?: string[];
  /** Workspace: its own topics. Team: topics ADDED to the workspace's (never instead of them). */
  restrictedTopics?: string[];
};

/** Does a team row still override anything once `rest` is what is left of it? */
export const hasOtherOverrides = (rest: Settings): boolean =>
  Object.values(rest).some(
    (value) => value !== undefined && !(Array.isArray(value) && value.length === 0)
  );

export const DEFAULT_THRESHOLD = 0.9;
export const DEPT_MIN_THRESHOLD = 0.9;
export const DEPT_MAX_THRESHOLD = 1.0;
export const MAX_ESCALATION_PHRASES = 50;

export const formatThreshold = (value: number): string => `${Math.round(value * 100)}%`;

/** How a team's own confidence compares with the one it inherits, in words (no number outside Advanced). */
export const comparedWithWorkspace = (own: number | undefined, inherited: number): string =>
  own === undefined || own === inherited
    ? 'same as the workspace'
    : own > inherited
      ? 'stricter than the workspace'
      : 'less strict than the workspace';

/** The closed "Advanced" header: each team whose confidence differs, or that none does. */
export const thresholdSummary = (
  teams: readonly { id: number; name: string }[],
  perDept: Record<string, Settings>,
  inherited: number
): string => {
  const differing = teams.flatMap((dept) => {
    const own = perDept[String(dept.id)]?.autoReplyHighConfidenceThreshold;
    return own === undefined || own === inherited
      ? []
      : [`${dept.name}: ${comparedWithWorkspace(own, inherited)}`];
  });
  return differing.length > 0 ? differing.join('; ') : 'Same for every team';
};

export const MODE_LABEL: Record<AutoReplyMode, string> = {
  all: 'Keyword rules and AI replies',
  check_only: 'Check only: nothing is emailed',
  rules_only: 'Keyword rules only',
};
export const MODES: AutoReplyMode[] = ['all', 'check_only', 'rules_only'];
/**
 * "Same as workspace" for a team switched on by its own override, while the workspace has never
 * stored what replies: the server stores keyword rules only for that team (it would otherwise
 * inherit the absent choice, which the AI reads as "reply"), until the workspace chooses.
 */
export const SAME_AS_WORKSPACE_NO_CHOICE =
  'Same as workspace (keyword rules only until the workspace chooses)';
export const MODE_HELP =
  'Keyword rules only: only your keyword rules reply — a rule that adds a knowledge base answer ("Template + KB") sends that answer too. The AI never replies on its own.';
export const CHECK_ONLY_HELP =
  'Check only: nothing automatic is emailed, except a mailbox\'s fixed receipt confirmation. Keyword rule replies and AI replies are written and go through every check; one that passed is kept as the thread\'s draft and recorded as "would have been sent" (Audit Logs), so you can see what would go out before you let it. This covers email only: Telegram bots and website chat widgets answer for real unless their own switches are off.';
/** The team keys the server's per-team change accepts (its list is strict: any other → 400). */
const TEAM_CHANGE_KEYS: readonly string[] = [
  'autoReplyEnabled',
  'autoReplyMode',
  'autoReplyRequestMissingInfo',
  'autoReplySuggestSolutions',
  'autoReplyHighConfidenceThreshold',
  'autoReplyPartialAnswer',
  'escalationPhrases',
];
export const STALE_SETTINGS =
  'These settings were changed by someone else since this page was loaded. They were read again; make the change again.';
/** Under the workspace default switched off, while a team is switched on by its own override. */
export const INHERITED_AI_OPTIONS_NOTE =
  'Automatic replies are off by default but on for at least one team. The AI options below apply to every team that is on, unless that team overrides them.';
export const RULES_ONLY_NOTE = 'These AI settings do not apply in "Keyword rules only".';

/** What changes between a team's settings: a new or changed key with its value, a dropped one as null. */
export const teamChange = (before: Settings, after: Settings): TeamSettingsChange['settings'] => {
  const change: TeamSettingsChange['settings'] = {};
  const was = before as Record<string, unknown>;
  const now = after as Record<string, unknown>;
  for (const key of new Set([...Object.keys(was), ...Object.keys(now)])) {
    if (!TEAM_CHANGE_KEYS.includes(key)) continue;
    if (JSON.stringify(was[key]) === JSON.stringify(now[key])) continue;
    change[key] = (now[key] ?? null) as TeamSettingsChange['settings'][string];
  }
  return change;
};

/**
 * Teams that will send MORE than a workspace confirmation says, because of their own choice: the
 * AI too (own "Keyword rules and AI replies"), or keyword rules under a check-only workspace (own
 * "Keyword rules only"). A switched-off team with such a stored choice is named too — the
 * backend applies it to threads that still carry that team.
 */
export const teamExceptions = (
  mode: AutoReplyMode | undefined,
  perDept: Record<string, Settings>,
  departments: ReadonlyArray<{ id: number; name: string; active?: boolean }>
): Array<{ team: string; mode: 'all' | 'rules_only' }> => {
  if (mode === undefined || mode === 'all') return [];
  const found: Array<{ team: string; mode: 'all' | 'rules_only' }> = [];
  for (const [id, own] of Object.entries(perDept)) {
    if (own?.autoReplyEnabled === false) continue;
    const wider =
      own?.autoReplyMode === 'all' ||
      (own?.autoReplyMode === 'rules_only' && mode === 'check_only');
    if (!wider) continue;
    const dept = departments.find((row) => String(row.id) === id);
    const name = dept ? dept.name : 'a team that no longer exists';
    found.push({
      team: dept?.active === false ? `${name} (switched off)` : name,
      mode: own.autoReplyMode as 'all' | 'rules_only',
    });
  }
  return found;
};

export const isMode = (value: unknown): value is AutoReplyMode =>
  value === 'all' || value === 'rules_only' || value === 'check_only';

/**
 * What a reset of a team's overrides makes WIDER than the team had: its stop phrases go, the AI
 * needs less confidence, partial answers or the missing-info email start. Each as a sentence for
 * the confirmation; nothing = the reset only narrows or changes nothing of these.
 */
export const widenedByReset = (team: Settings, workspace: Settings): string[] => {
  const changes: string[] = [];
  const phrases = team.escalationPhrases ?? [];
  if (phrases.length > 0)
    changes.push(
      `Removes this team's ${phrases.length === 1 ? 'stop phrase' : `${phrases.length} stop phrases`} (${phrases.map((phrase) => `"${phrase}"`).join(', ')}): a message containing one was never answered automatically.`
    );
  const own = team.autoReplyHighConfidenceThreshold;
  const inherited = workspace.autoReplyHighConfidenceThreshold ?? DEFAULT_THRESHOLD;
  if (own !== undefined && inherited < own)
    changes.push(
      `Lowers the confidence the AI needs before it replies from ${formatThreshold(own)} to ${formatThreshold(inherited)}.`
    );
  if (
    team.autoReplyPartialAnswer === 'hand_to_agent' &&
    workspace.autoReplyPartialAnswer === 'send_and_follow_up'
  )
    changes.push(
      'Lets the AI send an answer to only some of the questions and follow up (this team handed those to an agent).'
    );
  if (team.autoReplyRequestMissingInfo === false && (workspace.autoReplyRequestMissingInfo ?? true))
    changes.push(
      'Lets the AI email customers to ask for missing details (off for this team until now).'
    );
  return changes;
};

/** Does a team change anything of the default? Its extra restricted topics alone do not. */
export const overridesDefault = (settings: Settings | undefined): boolean =>
  // Only what a reset can clear: a key the server's per-team change does not know is not an
  // override the page can act on (it would leave a Reset button that changes nothing).
  hasOtherOverrides(
    Object.fromEntries(
      Object.entries(settings ?? {}).filter(([key]) => TEAM_CHANGE_KEYS.includes(key))
    )
  );

const TEAM_GONE =
  'This team is switched off or no longer exists, so its restricted topics cannot be changed.';
export const TOPIC_ALREADY_LISTED = 'Already in the list';
/**
 * A 404 on a topic change, in words: the plain sentence when it is about the team (the server's
 * "Team not found…", or no sentence at all on a team's list), otherwise what the server said.
 */
export const notFoundSentence = (err: unknown, team: boolean): string | undefined => {
  const told = getErrorBody(err)?.error;
  const sentence = typeof told === 'string' ? told.trim() : '';
  if (team && (sentence === '' || /^team not found/i.test(sentence))) return TEAM_GONE;
  return sentence || undefined;
};
export const RESET_KEEPS_TOPICS = "The reset keeps this team's extra restricted topics.";

/** The team map as it is saved: without restricted topics, and without a team left empty. */
export const withoutTopics = (teams: Record<string, Settings>): Record<string, Settings> =>
  Object.fromEntries(
    Object.entries(teams)
      .map(([key, { restrictedTopics: _omit, ...rest }]): [string, Settings] => [key, rest])
      .filter(([, rest]) => Object.keys(rest).length > 0)
  );

/** A team's own topics that the workspace does not have already (any letter case). */
export const extraTopics = (own: string[] | undefined, workspace: string[]): string[] => {
  const taken = new Set(workspace.map((topic) => topic.trim().toLowerCase()));
  return (own ?? []).filter((topic) => !taken.has(topic.trim().toLowerCase()));
};

/** What a team row says about the topics it cannot change. */
export const teamAlsoApplies = (workspaceCount: number): string =>
  workspaceCount === 0
    ? 'The workspace has no restricted topics; topics added here apply to this team only.'
    : `Added to the workspace's ${workspaceCount} ${workspaceCount === 1 ? 'topic' : 'topics'}, which always apply to this team and can only be changed in the Default row.`;

/** The pill look of the per-team choices, selected or not. */
export const pillClass = (selected: boolean): string =>
  `px-2 py-0.5 h-auto text-[10px] rounded-full ${
    selected ? 'bg-primary text-primary-foreground border-primary' : 'bg-background hover:bg-muted'
  }`;
