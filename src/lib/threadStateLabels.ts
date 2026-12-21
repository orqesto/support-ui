/**
 * The words of a thread's states, in one place (owner, label audit 2026-12-21). Every surface
 * that shows a state as a NAME reads it from here: the status chip, the filter option, the menu
 * row, the kanban column and card badge, the "Not shown" / "Also found in other views" bucket,
 * the dashboard card and the notification setting. `threadStateLabels.test.ts` pins that they
 * agree, so a rename here is a rename everywhere.
 *
 * Rules: sentence case (first word only, plus SLA / AI / KB); no ALL-CAPS (a design that wants
 * caps uses the CSS class `uppercase`); "·" joins a qualifier, never a dash.
 *
 * A lower-layer leaf on purpose (no imports): `lib/kanbanColumns.ts` reads it, and `lib` must
 * not import a feature. The messages feature re-exports what its chips need.
 */

/** The work board: one word per lifecycle state. */
export const LIFECYCLE_LABELS = {
  needs_us: 'Needs us',
  open: 'Open',
  in_progress: 'In progress',
  /** Waiting on the customer (BE lifecycle `awaiting`). */
  awaiting: 'Pending',
  /** Parked (BE status `pending`, `parked_at` set). */
  on_hold: 'On hold',
  resolved: 'Resolved',
  closed: 'Closed',
  not_customer_work: 'Not customer work',
  filtered: 'Filtered',
} as const;

/** The triage lanes and queues (kanban Triage tab, Queue filter). */
export const QUEUE_LABELS = {
  not_analysed: 'Not analysed',
  archived: 'Archived',
  suspicious: 'Suspicious',
  spam: 'Spam',
  spam_unconfirmed: 'Spam · to confirm',
  spam_confirmed: 'Spam · confirmed',
  outbound_echo: 'Outbound echo',
  no_lane: 'Other',
  needs_routing: 'Needs routing',
} as const;

/** Thread marks that are not a lifecycle or a queue. */
export const THREAD_MARK_LABELS = {
  /** A thread from a knowledge-base source (`metadata.isFromKBSource`). */
  from_kb: 'From knowledge base',
  /** We wrote first and nobody replied yet (one-sided outbound). */
  no_reply_yet: 'No reply yet',
  also_matched_team: 'Also matched a team',
} as const;

/**
 * SLA, split by place (owner 2026-12-21): the filter, the saved-view pill and the dashboard
 * name the state; the SLA chip on a row reads "Breached · 3w over" / "At risk · 2h left".
 */
export const SLA_LABELS = {
  breached: 'SLA breached',
  at_risk: 'SLA at risk',
  chip_breached: 'Breached',
  chip_at_risk: 'At risk',
} as const;

/** The names of filters (and of their Signals-menu sections) that are not a state. */
export const FILTER_NAME_LABELS = {
  aiState: 'AI state',
  /** The KB save outcome filter and Signals group (its marks stay "KB: Saved" etc.). */
  kbOutcome: 'KB save',
} as const;

/** The "Not shown" / "Also found in other views" buckets: each the word of the state it holds. */
export const HIDDEN_BUCKET_LABELS = {
  terminal: 'Resolved or closed',
  knowledgeBase: THREAD_MARK_LABELS.from_kb,
  awaitingOrReplied: LIFECYCLE_LABELS.awaiting,
  needsRouting: QUEUE_LABELS.needs_routing,
  spam: QUEUE_LABELS.spam,
  suspicious: QUEUE_LABELS.suspicious,
  notAnalysed: QUEUE_LABELS.not_analysed,
  archived: QUEUE_LABELS.archived,
  orphanOutgoing: QUEUE_LABELS.outbound_echo,
  other: 'Hidden by this view',
} as const;
