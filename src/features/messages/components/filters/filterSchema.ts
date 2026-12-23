/**
 * One declarative description of every inbox filter, shared by the desktop token bar
 * and the mobile sheet.
 *
 * The old panel hard-coded each control's markup, so adding a filter meant another
 * block in an already-oversized file and the two surfaces drifted apart. Here a filter
 * is data: the bar, the browse menu, the search index, the value panels and the mobile
 * drill-downs are all generated from this list.
 *
 * Every key is a real `FilterState` key that the messages query already sends. Nothing
 * here invents a param the API cannot honour — see the notes on `ageRange` and
 * `receivedAt`, which are two DIFFERENT filters that the design prototype conflated.
 */
import {
  FILTER_NAME_LABELS,
  LIFECYCLE_LABELS,
  QUEUE_LABELS,
  SLA_LABELS,
  THREAD_MARK_LABELS,
} from '@/lib/threadStateLabels';
import { rangeValue } from './receivedRange';
import {
  aiStateOptions,
  MADE_BY_OPTIONS,
  MADE_BY_REFINES,
  servesThreadSignals,
  type AiStateOption,
  type FilterSignals,
} from '../aiStateOptions';
import {
  ALSO_MATCHED_TEAM_LABEL,
  KB_FILTER_LABEL,
  KB_OUTCOME_LABELS,
  MERGED_THREADS_LABEL,
} from '../signalLabels';
import type { FilterState } from '@/features/messages/stores/messagesStore';
import { readAppliesTo, scopeReadToTriage } from '@/lib/triageRead';

export type FilterGroup = 'Queue' | 'Routing' | 'AI & links' | 'Flags';

/** Keys the token bar drives. A subset of FilterState — `status` and
 *  `excludeAwaitingResponse` stay on their own controls (they are view-level toggles,
 *  not user-chosen filters).
 *
 *  `received` is the one key here that is not a single `FilterState` field: it stands
 *  for the three that answer "when did this arrive" (`ageRange` plus the two range
 *  bounds), which are one control and one token to the user. `receivedValue` reads it
 *  and `RECEIVED_KEYS` clears it. */
export type FilterKey =
  | 'search'
  | 'threadStatus'
  | 'lifecycle'
  | 'queue'
  | 'read'
  | 'priority'
  | 'assigneeId'
  | 'received'
  | 'receivedAt'
  | 'messageSourceId'
  | 'departmentId'
  | 'aiState'
  | 'linked'
  | 'labelId'
  | 'slaBreached'
  | 'slaAtRisk'
  | 'hasAttachments'
  | 'showKBOnly'
  | 'kbOutcome'
  | 'hasMergedThreads'
  | 'alsoMatchedTeam';

export type FilterOption = {
  value: string;
  label: string;
  /** Swatch colour — priorities, departments, labels and thread statuses carry one. */
  dot?: string;
  /** Sub-heading in the value list (message sources group by channel). */
  section?: string;
  /**
   * Muted trailing detail — volume, provenance, anything that separates a real option
   * from a one-off. The "Received at" list uses it to say how many conversations an
   * address carries and whether our own server recorded it taking delivery, which is
   * the difference between an alias and a stranger who was once cc'd.
   */
  hint?: string;
};

export type FilterDef = {
  key: FilterKey;
  label: string;
  group: FilterGroup;
  /** `select` picks one option · `flag` is an on/off pill · `free` is the search text ·
   *  `date` is a bucket OR an explicit range. */
  kind: 'select' | 'flag' | 'free' | 'date';
  /** Several values at once, sent as a CSV the API turns into an `IN (…)`. Picking is a
   *  toggle rather than a replace, and the panel stays open. */
  multi?: boolean;
  /** Offers `is` / `is not`. Only three filters can be inverted server-side — see
   *  `NEGATABLE_KEYS`, which is the list the API honours. */
  negatable?: boolean;
  /** Hidden in kanban mode — the board's columns ARE these filters. */
  listOnly?: boolean;
  /** Only meaningful in kanban mode. */
  kanbanOnly?: boolean;
  /** Setting this filter clears that one; they partition disjoint sets and a
   *  combination of the two always matches nothing. */
  exclusiveWith?: FilterKey;
  /** Shown above the value list — the AI states are not self-explanatory. */
  /** A plain string is one paragraph; a list is one line per entry (own scroll, bounded height). */
  help?: string | string[];
  tone?: 'red' | 'amber';
  options?: FilterOption[];
  /**
   * A second choice that only applies once the parent has a value — with `appliesTo`, only once
   * it holds one of those values (Made by refines Suggestion and Auto-handled only).
   */
  sub?: {
    key: 'linkedTicketStatus' | 'madeBy';
    label: string;
    options: FilterOption[];
    appliesTo?: readonly string[];
  };
  /**
   * The options could not be read. The filter is kept (not dropped as empty) and its panel
   * says so with a retry — an empty picker would read as "there is nothing to filter by".
   */
  loadError?: OptionsLoadError;
};

export type OptionsLoadError = { message: string; onRetry: () => void };

const LIFECYCLE: FilterOption[] = [
  // Open OR in progress: the list's default view, so a token can name it.
  { value: 'needs_us', label: LIFECYCLE_LABELS.needs_us },
  { value: 'open', label: LIFECYCLE_LABELS.open },
  { value: 'in_progress', label: LIFECYCLE_LABELS.in_progress },
  { value: 'awaiting', label: LIFECYCLE_LABELS.awaiting },
  { value: 'pending', label: LIFECYCLE_LABELS.on_hold },
  { value: 'resolved', label: LIFECYCLE_LABELS.resolved },
];

/**
 * Kanban's own status filter. NO 'resolved' — the prototype offers one, but
 * `ThreadStatusFilter` has never had it and the URL layer would drop it, so the option
 * would look available and quietly do nothing. Kanban's Resolved COLUMN is a different
 * mechanism; this is the filter.
 */
const THREAD_STATUS: FilterOption[] = [
  { value: 'open', label: LIFECYCLE_LABELS.open, dot: '#0ea5e9' },
  { value: 'in_progress', label: LIFECYCLE_LABELS.in_progress, dot: '#3b82f6' },
  { value: 'pending', label: LIFECYCLE_LABELS.on_hold, dot: '#8b5cf6' },
  { value: 'closed', label: LIFECYCLE_LABELS.closed },
];

const QUEUE: FilterOption[] = [
  { value: 'not_analysed', label: QUEUE_LABELS.not_analysed },
  { value: 'archived', label: QUEUE_LABELS.archived },
  { value: 'suspicious', label: QUEUE_LABELS.suspicious },
  { value: 'spam', label: QUEUE_LABELS.spam },
  /**
   * The two halves of Spam (SP-D3). They partition `spam` exactly: unconfirmed is the one an
   * agent WORKS — the system put these here and no person has agreed yet — and confirmed is the
   * settled residue. Backend since #757/#772; unreachable from any UI until now.
   */
  { value: 'spam_unconfirmed', label: QUEUE_LABELS.spam_unconfirmed },
  { value: 'spam_confirmed', label: QUEUE_LABELS.spam_confirmed },
  // Our own sent mail ingestion could not pair with an inbound parent.
  //
  // ⚠️ It is no longer "the only way to reach those rows" — the board's Other column shows
  // them, and `no_lane` below is the broader lens that contains them. Kept because it is the
  // NARROWER, named one: "outbound echo" says what a row is, where "other" only says what it
  // is not.
  { value: 'outbound_echo', label: QUEUE_LABELS.outbound_echo },
  // The complement of the board's nine classification lanes. Offered here so thread view can
  // reach what the board's tenth column shows — the two surfaces were reported together.
  { value: 'no_lane', label: QUEUE_LABELS.no_lane },
];

const READ: FilterOption[] = [
  { value: 'unread', label: 'Unread' },
  { value: 'read', label: 'Read' },
];

const PRIORITY: FilterOption[] = [
  { value: 'low', label: 'Low', dot: '#22c55e' },
  { value: 'medium', label: 'Medium', dot: '#eab308' },
  { value: 'high', label: 'High', dot: '#f97316' },
  { value: 'critical', label: 'Critical', dot: '#ef4444' },
];

/**
 * Age buckets, mapped to the API's `ageRange` enum.
 *
 * These four are the API's own, which is why there is no "Today" among them. Anything
 * they cannot express — a single day, a week in March — is now the explicit range that
 * shares this control; see `receivedRange.ts`.
 */
export const AGE_RANGE: FilterOption[] = [
  { value: 'lt24h', label: 'Last 24 hours' },
  { value: '1to7d', label: '1–7 days' },
  { value: '1to4w', label: '1–4 weeks' },
  { value: 'gt1mo', label: 'Over a month' },
];

const LINKED: FilterOption[] = [
  { value: 'has_ticket', label: 'Has Ticket' },
  { value: 'has_jira', label: 'Has Jira' },
];

const LINKED_TICKET_STATUS: FilterOption[] = [
  { value: 'pending', label: 'Pending' },
  { value: 'open', label: 'Open' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'closed', label: 'Closed' },
];

/** What each AI State option means, by value; the help above the list names every option offered. */
const AI_STATE_HINTS: Record<string, string> = {
  // The next step (one per thread).
  review: 'a person must decide: the AI flagged it (the thread says why)',
  suggestion: 'the customer wrote last and a prepared reply is waiting (AI or keyword rule)',
  customer_waits: 'the customer wrote last and nothing is prepared',
  // Facts beside it.
  auto_handled:
    'an automatic reply was sent (AI or keyword rule; it stays after a reply or resolve)',
  lead: 'a thread of a lead team, identified as a business lead',
  contradiction: 'the message conflicts with an earlier statement',
  spam: 'the newest email is spam, or an agent marked it so',
  suspicious: 'the newest email looks suspicious, or an agent marked it so',
  // An older backend's single values.
  needs_review: 'AI flagged it for a human',
  needs_info: 'AI flagged it as needing more information',
  bot_handled: 'AI sent an automated reply',
  no_reply_needed: 'the customer only thanked or confirmed',
};

export const aiStateHelp = (options: AiStateOption[]): string[] =>
  options.map((option) => `${option.label} — ${AI_STATE_HINTS[option.value]}`);

/** Whether a filter's second choice applies to its current value (`sub.appliesTo`). */
export const subApplies = (def: FilterDef, value: string | undefined): boolean => {
  if (!def.sub || !value) return false;
  const appliesTo = def.sub.appliesTo;
  if (!appliesTo) return true;
  return value.split(',').some((part) => appliesTo.includes(part.trim()));
};

/**
 * Made by, under the AI State: who made the reply a Suggestion or Auto-handled thread names.
 * Offered only by a backend that serves the signals, and only where the workspace has keyword
 * replies (`signals.keywordReply`): elsewhere every such reply is the AI's. Also offered while
 * Made by is set (`madeByActive`: an old keyword link where there are none), so its token shows
 * and it can be changed or cleared.
 */
const madeBySub = (signals: FilterSignals | null, madeByActive?: boolean): FilterDef['sub'] =>
  servesThreadSignals(signals) && (signals?.keywordReply || madeByActive)
    ? {
        key: 'madeBy',
        label: 'Made by',
        options: MADE_BY_OPTIONS,
        appliesTo: MADE_BY_REFINES,
      }
    : undefined;

/** The KB mark's outcomes. "Saved" also lists "Saved · cleaned by Odly" (the backend's rule). */
const KB_OUTCOME: FilterOption[] = Object.entries(KB_OUTCOME_LABELS).map(([value, label]) => ({
  value,
  label,
}));

/** Options that come from the workspace rather than a constant. */
export type DynamicOptions = {
  assignees: FilterOption[];
  departments: FilterOption[];
  sources: FilterOption[];
  labels: FilterOption[];
  /** Addresses of ours that mail actually arrived at. */
  aliases: FilterOption[];
  /** The address list could not be read (timed out / failed): shown with a retry. */
  aliasesError?: OptionsLoadError;
  /**
   * Lead qualification is not configured (`lead-config.configured === false`): the "Lead" AI
   * state is not offered. Absent/false ⇒ offered, as before.
   */
  leadsHidden?: boolean;
  /**
   * What the workspace has (`received-at-options` → `signals`). `null` or absent: an older
   * backend — today's single-select AI list and none of the signal filters, whose values such a
   * backend would not know.
   */
  signals?: FilterSignals | null;
  /**
   * Whether `signals` is the workspace's answer (`known`), a stand-in while the read runs
   * (`loading`: every signal on), or a stand-in the list stopped waiting for (`waited`). Absent:
   * known.
   */
  signalsState?: 'loading' | 'waited' | 'known';
  /** Made by is set in the current filters: its sub-choice is offered even without keyword replies. */
  madeByActive?: boolean;
};

export const EMPTY_DYNAMIC_OPTIONS: DynamicOptions = {
  assignees: [],
  departments: [],
  sources: [],
  labels: [],
  aliases: [],
};

/**
 * The filter list, with workspace-specific options folded in.
 *
 * A `select` filter with no options is dropped: an empty picker is a dead end, and the
 * old panel's habit of rendering one is why a workspace with no labels could not reach
 * its own label filter.
 */
const signalDefs = (signals: FilterSignals | null): FilterDef[] => [
  ...(signals?.kbOutcome
    ? [
        {
          key: 'kbOutcome',
          label: KB_FILTER_LABEL,
          group: 'Flags',
          kind: 'select',
          options: KB_OUTCOME,
        } satisfies FilterDef,
      ]
    : []),
  ...(signals?.mergedThreads
    ? [
        {
          key: 'hasMergedThreads',
          label: MERGED_THREADS_LABEL,
          group: 'Flags',
          kind: 'flag',
        } satisfies FilterDef,
      ]
    : []),
  ...(signals?.alsoMatched
    ? [
        {
          key: 'alsoMatchedTeam',
          label: ALSO_MATCHED_TEAM_LABEL,
          group: 'Flags',
          kind: 'flag',
        } satisfies FilterDef,
      ]
    : []),
];

export const buildFilterDefs = (dynamic: DynamicOptions): FilterDef[] => {
  const signals = dynamic.signals ?? null;
  const aiOptions = aiStateOptions(signals, dynamic.leadsHidden === true);
  const defs: FilterDef[] = [
    { key: 'search', label: 'Search', group: 'Queue', kind: 'free' },
    {
      key: 'threadStatus',
      label: 'Status',
      group: 'Queue',
      kind: 'select',
      kanbanOnly: true,
      options: THREAD_STATUS,
    },
    {
      key: 'lifecycle',
      label: 'Status',
      group: 'Queue',
      kind: 'select',
      listOnly: true,
      negatable: true,
      options: LIFECYCLE,
    },
    {
      key: 'queue',
      label: 'Queue',
      group: 'Queue',
      kind: 'select',
      listOnly: true,
      negatable: true,
      exclusiveWith: 'lifecycle',
      options: QUEUE,
    },
    { key: 'read', label: 'Read', group: 'Queue', kind: 'select', listOnly: true, options: READ },
    {
      key: 'priority',
      label: 'Priority',
      group: 'Queue',
      kind: 'select',
      multi: true,
      options: PRIORITY,
    },
    {
      key: 'assigneeId',
      label: 'Assignee',
      group: 'Queue',
      kind: 'select',
      options: dynamic.assignees,
    },
    // Buckets AND an explicit range, one control. `kind: 'date'` is what tells the
    // panels to render the second half; the four buckets are still the quick path.
    { key: 'received', label: 'Received', group: 'Queue', kind: 'date', options: AGE_RANGE },
    {
      key: 'messageSourceId',
      label: 'Source',
      group: 'Routing',
      kind: 'select',
      options: dynamic.sources,
    },
    // NOT a date filter, despite the key: the address the mail was delivered to. One
    // mailbox answers to info@, sales@ and support@, so `messageSourceId` cannot
    // separate them — and the label has to say so, or it reads like a timestamp.
    //
    // It was "Sent to", which read as mail WE sent — the opposite of what this selects.
    // That ambiguity cost a round of confusion about whether the list should be built
    // from the From header instead. "Delivered to" states the direction outright.
    {
      key: 'receivedAt',
      label: 'Delivered to',
      group: 'Routing',
      kind: 'select',
      options: dynamic.aliases,
      loadError: dynamic.aliases.length === 0 ? dynamic.aliasesError : undefined,
    },
    {
      key: 'departmentId',
      label: 'Team',
      group: 'Routing',
      kind: 'select',
      options: dynamic.departments,
    },
    {
      key: 'aiState',
      label: FILTER_NAME_LABELS.aiState,
      group: 'AI & links',
      kind: 'select',
      // Several values at once (a CSV the backend ORs); an older backend knows one value.
      multi: servesThreadSignals(signals),
      negatable: true,
      help: aiStateHelp(aiOptions),
      options: aiOptions,
      ...(madeBySub(signals, dynamic.madeByActive)
        ? { sub: madeBySub(signals, dynamic.madeByActive) }
        : {}),
    },
    {
      key: 'linked',
      label: 'Linked',
      group: 'AI & links',
      kind: 'select',
      options: LINKED,
      sub: { key: 'linkedTicketStatus', label: 'Ticket status', options: LINKED_TICKET_STATUS },
    },
    {
      key: 'labelId',
      label: 'Label',
      group: 'AI & links',
      kind: 'select',
      multi: true,
      options: dynamic.labels,
    },
    { key: 'slaBreached', label: SLA_LABELS.breached, group: 'Flags', kind: 'flag', tone: 'red' },
    { key: 'slaAtRisk', label: SLA_LABELS.at_risk, group: 'Flags', kind: 'flag', tone: 'amber' },
    { key: 'hasAttachments', label: 'Attachments', group: 'Flags', kind: 'flag' },
    // Named for what the row in the not-shown menu says, so the token a jump leaves behind
    // is recognisable as the thing that was clicked.
    { key: 'showKBOnly', label: THREAD_MARK_LABELS.from_kb, group: 'Flags', kind: 'flag' },
    // The marks and links a thread row shows, each offered only once the workspace has one.
    ...signalDefs(signals),
  ];

  return defs.filter(
    (def) => def.kind !== 'select' || (def.options?.length ?? 0) > 0 || def.loadError !== undefined
  );
};

/**
 * Which filters belong to which board mode — the single source for both the schema
 * flags below and `viewAppliesTo`.
 *
 * LIST_ONLY exists because every kanban column hard-sets its own `lifecycle` (and uses
 * `view` for the queue axis) and a column's own filters win over the shared ones. Those
 * three cannot move a card on the board no matter what the bar sends.
 */
export const LIST_ONLY_KEYS: FilterKey[] = ['lifecycle', 'queue', 'read'];
export const KANBAN_ONLY_KEYS: FilterKey[] = ['threadStatus'];

// `readAppliesTo` and `scopeReadToTriage` moved to `@/lib/triageRead` (modularity task F2): the
// messages store and the thread query use them. Re-exported for existing importers.
export { readAppliesTo, scopeReadToTriage };

/**
 * Does a filter key do anything here? Independent of whether its OPTIONS have loaded —
 * that is a separate, temporary condition.
 *
 * `filters` is optional: callers that cannot see the current filter state get the
 * mode-only answer, which is the old behaviour. Pass it wherever it is available so the
 * read control appears only where read state exists.
 */
export const keyAppliesInMode = (
  key: string,
  isKanban: boolean,
  filters?: Pick<FilterState, 'queue' | 'columnId'>
): boolean => {
  if (key === 'read' && filters && !readAppliesTo(filters)) return false;
  return isKanban
    ? !(LIST_ONLY_KEYS as string[]).includes(key)
    : !(KANBAN_ONLY_KEYS as string[]).includes(key);
};

/** Filters usable in the current board mode (and, given `filters`, under the current lens). */
export const visibleDefs = (
  defs: FilterDef[],
  isKanban: boolean,
  filters?: Pick<FilterState, 'queue' | 'columnId'>
): FilterDef[] => defs.filter((def) => keyAppliesInMode(def.key, isKanban, filters));

export const GROUP_ORDER: FilterGroup[] = ['Queue', 'Routing', 'AI & links', 'Flags'];

/** A value panel's search found nothing: named for what the list holds. */
export const noOptionMatchText = (def: FilterDef, query: string): string =>
  `No ${def.key === 'receivedAt' ? 'address' : 'option'} matches “${query.trim()}”.`;

/** `'all'` and `''` are how this codebase spells "no filter". */
export const isUnset = (value: unknown): boolean =>
  value === undefined || value === null || value === '' || value === 'all' || value === false;

/** The three `FilterState` fields behind the one `received` control. */
export const RECEIVED_KEYS = ['ageRange', 'receivedFrom', 'receivedTo'] as const;

/**
 * "When did it arrive", as one value: the bucket if a bucket is set, otherwise the
 * explicit range. Never both — the panels clear one when setting the other, so this
 * preferring the bucket is a tiebreak that should not come up.
 */
export const receivedValue = (filters: FilterState): string | undefined => {
  if (filters.ageRange && filters.ageRange !== 'all') return filters.ageRange;
  if (filters.receivedFrom || filters.receivedTo)
    return rangeValue(filters.receivedFrom, filters.receivedTo);
  return undefined;
};

export const filterValue = (filters: FilterState, key: FilterKey): string | undefined => {
  if (key === 'received') return receivedValue(filters);
  const raw = (filters as Record<string, unknown>)[key];
  if (isUnset(raw)) return undefined;
  return raw === true ? 'true' : String(raw);
};

// ── multi-value ─────────────────────────────────────────────────────────────

/** A CSV field's values. `'all'` and `''` both mean none, so both come back empty. */
export const csvValues = (raw: unknown): string[] =>
  typeof raw === 'string' && !isUnset(raw)
    ? [
        ...new Set(
          raw
            .split(',')
            .map((part) => part.trim())
            .filter(Boolean)
        ),
      ]
    : [];

/** Add or remove one value, back in the CSV form the API reads. Empty clears to `'all'`. */
export const toggleCsvValue = (raw: unknown, value: string): string => {
  const values = csvValues(raw);
  const next = values.includes(value)
    ? values.filter((entry) => entry !== value)
    : [...values, value];
  return next.length > 0 ? next.join(',') : 'all';
};

/** Is this one of the picked values? Works for single-valued filters too, where the CSV
 *  happens to have one entry. */
export const isPicked = (raw: unknown, value: string): boolean => csvValues(raw).includes(value);

// ── negation ────────────────────────────────────────────────────────────────

/**
 * The filters the API can invert — `NEGATABLE_FILTERS` in `filterPredicates.ts`.
 * Anything else in `negate` is dropped server-side, so offering it would be a control
 * that visibly does nothing.
 */
export const NEGATABLE_KEYS = ['lifecycle', 'queue', 'aiState'] as const;
export type NegatableKey = (typeof NEGATABLE_KEYS)[number];

export const isNegated = (filters: FilterState, key: string): boolean =>
  csvValues(filters.negate).includes(key);

/** The `negate` CSV with one key switched on or off. Empty is `''`, not `'all'` — this
 *  is a list of names, and `'all'` would name a filter that does not exist. */
export const withNegation = (filters: FilterState, key: string, on: boolean): string => {
  const current = csvValues(filters.negate).filter((entry) => entry !== key);
  return (on ? [...current, key] : current).join(',');
};
