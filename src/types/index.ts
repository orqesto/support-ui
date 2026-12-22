import type { WhatsAppWindow } from '@/lib/whatsappWindowState';
import type { ReplyBlock } from '@/lib/replyBlockState';
import type { GlobalRole, OrganizationRole, AllianceRole, PermissionOverrides } from './roles';

export type Department = {
  id: number;
  name: string;
  slug: string;
  description: string | null;
  // Up to 3 example emails for the AI team choice. Absent on an older backend.
  exampleMessages?: string[];
  color: string | null;
  active: boolean;
  // Org-level fallback department: where messages land when no source/rule resolves one.
  // Exactly one per organization.
  isDefault: boolean;
  // Derived source reachability (orthogonal to `active`). `hasMessageSource`: a live message
  // channel routes here (in message_source_departments of an enabled, non-KB source) — i.e.
  // it can receive tickets. `kbOnly`: no live channel, but a KB source is scoped to it.
  // A dept with both false is unserved: disable+mark it in user-assignment, hide it in
  // operational (queue/ticket-move) lists. Optional for back-compat with any cached payload.
  hasMessageSource?: boolean;
  kbOnly?: boolean;
  // Team roles (teams builder). Absent on an older backend; the single-holder roles are true for
  // at most one team per workspace, `intentRouted` for several.
  generalRules?: boolean;
  billingExtraction?: boolean;
  receivesPromotional?: boolean;
  analysisPreferred?: boolean;
  intentRouted?: boolean;
  // The built-in preset the team was made from, if any.
  presetKey?: string | null;
};

/** The backend's next step for a thread (thread signals, 2026-12-22). */
export type NextStep = 'review' | 'suggestion' | 'customer_waits';
/** Who made a prepared or sent reply. */
export type SignalMadeBy = 'ai' | 'keyword_rule';
/** Why a stored reply was withdrawn. */
export type DraftWithdrawnReason = 'rule_off' | 'rule_deleted' | 'drafts_off' | 'answered' | 'newer_email';

export type ChannelType = 'email' | 'telegram' | 'slack' | 'chat' | 'whatsapp' | 'other';
// Drives which integrations count as message sources in the inbox filter, the spam-log
// filter and the dashboard. 'whatsapp' was missed when the channel shipped, so WhatsApp
// sources existed but were filtered out of all three.
export const MESSAGE_SOURCE_TYPES = [
  'email',
  'gmail',
  'telegram',
  'slack',
  'chat',
  'whatsapp',
] as const;
export type MessageSourceType = (typeof MESSAGE_SOURCE_TYPES)[number];
/** Which surface the Messages screen renders. Persisted in localStorage and the `mode` URL param. */
export type MessagesDisplayMode = 'threads' | 'contacts' | 'kanban';
/** Which surface the Tickets screen renders. Persisted in the `mode` URL param. */
export type TicketsDisplayMode = 'list' | 'kanban';
export type TicketStatus = 'pending' | 'open' | 'in_progress' | 'resolved' | 'closed';
export type TicketPriority = 'low' | 'medium' | 'high' | 'critical';
export type ThreadStatus =
  | 'open' // user-settable: unprocessed (DB: 'new')
  | 'in_progress' // user-settable: agent working
  | 'pending' // user-settable: awaiting more info
  | 'resolved' // user-settable: resolved with KB capture
  | 'closed' // user-settable: done, no KB capture
  | 'filtered' // system: spam/noreply, hidden from inbox
  | 'needs_routing'; // system: routing engine found no winner; awaiting manual triage

export type User = {
  id: number;
  email: string;
  /** Their own profile photo key (`GET /api/users/me`); null without one. */
  photoKey?: string | null;
  firstName: string;
  lastName: string | null;
  position: string | null;
  role: GlobalRole; // Global role (admin, user)
  organizationRole?: OrganizationRole; // Role in current organization
  // Alliance memberships (multi-org identity, Phase 4/5). Present when the BE user payload
  // carries the caller's alliance roles; drives the console nav gate (UX only — the BE
  // re-validates alliance authority server-side on every /api/alliances call).
  allianceMemberships?: { allianceId: number; role: AllianceRole }[];
  departmentIds?: number[]; // ALL department IDs the user belongs to in their current organization
  /**
   * The subset of `departmentIds` the IDENTITY PROVIDER granted (Role-Model v2 dual-source:
   * `user_departments.source = 'provisioned'`). Absent on an older backend, which is why
   * every reader must default it to `[]` rather than assume it is present.
   *
   * These are the departments a workspace admin cannot durably remove: the alliance/SCIM
   * reconcile clears and relinks only 'provisioned' rows, so unticking one would leave the
   * row untouched and the member would keep the access. The editor shows them locked and
   * says why, instead of offering an edit that silently does nothing.
   */
  provisionedDepartmentIds?: number[];
  /**
   * A mentor in this workspace (1.1.330): pickable by hand, never routed to. The service fills
   * false when an older backend leaves it out.
   */
  isMentor?: boolean;
  permissionOverrides?: PermissionOverrides; // Wave 5 B per-user overrides on top of org role
  organizationId?: number; // Current organization ID
  organizationSlug?: string; // Slug of the current organization (present in login response)
  // Optional contact methods
  telegram?: string | null; // Telegram username (e.g., @username)
  slack?: string | null; // Slack username or user ID
  phone?: string | null; // Phone number
  // The email signature of the CURRENT workspace (one per workspace: a person in several brand
  // workspaces signs off as each brand). Reloaded with /api/users/me on every workspace switch.
  signature?: string | null;
  // True while `signature` is the copy of the person's old one-for-every-workspace signature and
  // they have not saved or kept it in this workspace: the reply box asks them to check it.
  // Absent on a backend from before per-workspace signatures — treat as false.
  signatureNeedsReview?: boolean;
  // SCIM: true when the member is IdP-managed by the BE's robust signal
  // (auth_provider='scim' OR per-org scim_external_id set OR a member of a SCIM
  // group in this org) — NOT scim_external_id alone, which JumpCloud omits on
  // Users. Their role/dept is owned by the IdP, so the in-app editor renders
  // read-only for them (D2-01).
  scimManaged?: boolean;
  /**
   * The directory's relationship with this membership is LIVE — a SCIM external id, an
   * alliance-managed row, or membership of a synced group.
   *
   * `scimManaged` also counts `auth_provider='scim'`, which never clears, so it stays true
   * for any account SCIM ever created. Guards need that breadth; the BADGE does not — three
   * accounts once read "IdP-managed" while the IdP had no current relationship with them at
   * all. Absent on older backends, so `undefined` must not be read as false.
   */
  idpLinkActive?: boolean;
  /**
   * Does this account have a password anyone can sign in with? False for a
   * SCIM-provisioned account, which is inserted with a non-matching sentinel and can
   * therefore only reach the app through SSO. Settings uses it to offer "Set a
   * password" (with no current-password field, since there is no current password)
   * rather than a change form the person can never satisfy. Optional: absent from
   * older responses, and every reader must treat `undefined` as "assume it has one".
   */
  hasPassword?: boolean;
  createdAt: string;
  updatedAt?: string;
};

/**
 * The addresses a message was delivered to.
 *
 * One mailbox answers to several — info@, sales@ and support@ can all land in
 * the same integration — so this is what tells an agent which of our addresses
 * a customer actually wrote to. Undefined on every message ingested before the
 * BE started recording it, so every render site must tolerate its absence
 * rather than reach into the lists.
 */
export type MessageRecipients = {
  to: string[];
  cc: string[];
  bcc: string[];
};

export type Message = {
  /**
   * Spam-log cards only (`spamlog_NN`): present when the backend cut the body at its per-card
   * bound — the FULL length, so the dialog can say how much it is showing. Absent = whole body.
   */
  contentTruncatedFrom?: number;
  id: number;
  // Jira-style human-readable ID (e.g. 'SUP-42'). Set once routing settles;
  // NULL during backfill window or for unstamped legacy rows. FE renders
  // publicId when present, falls back to #id. See planning/public-id-design.md.
  publicId?: string | null;
  channel: ChannelType;
  /**
   * The connected account the thread belongs to (a mailbox, a bot…). `null` = none: a website
   * chat then has no email account to send a reply from. Absent = this record does not say.
   */
  messageSourceId?: number | null;
  sender: string;
  subject: string | null;
  status: ThreadStatus;
  needsHumanReview: boolean;
  /**
   * WHY the thread needs review (`conversations.needs_review_reason`, a code — see
   * `NEEDS_REVIEW_REASON_LABELS`). OPTIONAL: an older backend sends nothing and the badge keeps
   * its plain "Needs review".
   */
  needsReviewReason?: string | null;
  /**
   * Why the router auto-assigned the thread: contact_manager | client_history | skill_match |
   * load_balance. Absent/null ⇒ nothing is shown.
   */
  autoRoutedReason?: string | null;
  /** Skill evidence behind a skill_match (BE 2026-11-02); absent on an older backend. */
  autoRoutedMatches?: Array<{ key: string; value: string; source: string; evidence: string | null }> | null;
  createdAt: string;
  updatedAt?: string;
  metadata?: Record<string, unknown> | null;
  externalThreadId?: string | null;
  isLead?: boolean;
  assigneeId?: number | null;
  assigneeName?: string | null;
  /** Profile photo key (`GET /api/user-photos/:key`); null without one or when not visible here. */
  assigneePhotoKey?: string | null;
  assignedAt?: string | null;
  departmentId?: number | null;
  nearMissDepts?: number[]; // Wave 5 C-1 / Wave 4 PR 9 — runner-up depts within threshold of winner
  priority?: TicketPriority | null;
  categoryId?: number | null;
  closedAt?: string | null;
  /** When the conversation was resolved (GET /api/messages/:id). */
  resolvedAt?: string | null;
  /**
   * The resolver's display name. Newer backends only — absent on one that predates it, so every
   * reader must treat undefined as "unknown", never as "nobody".
   */
  resolvedByName?: string | null;
  /** ISO 639-1 language stamped at ingestion from the latest inbound message. Newer backends only. */
  detectedLanguage?: string | null;
  // "Parked" overlay (Pending). Nullable timestamp that coexists with the flow
  // state (awaiting/replied) — set when parked, cleared on client reply or any
  // other status change. When present, the FE shows the Pending badge regardless
  // of status. Parking does not pause SLA.
  parkedAt?: string | null;
  /** On hold's reason and recheck date (2026-10-19) — meaningful only while `parkedAt` is set. */
  parkedReason?: string | null;
  parkedUntil?: string | null;
  attachmentCount?: number;
  slaResponseMinutes?: number | null;
  /**
   * When the customer's current wait for a PERSON began: the first customer message with no human
   * reply after it (backend migration 0230). null = nobody is waiting. Absent (undefined) = a
   * backend from before it; the badges then keep the old clock.
   */
  slaWaitStartedAt?: string | null;
  /** Thread SLA by priority (backend 0238): the resolution target, and the running cycle's start
   * (first unanswered customer message after the latest resolve). Absent from an older backend. */
  slaResolutionMinutes?: number | null;
  slaResolutionStartedAt?: string | null;
  slaResponseBreached?: boolean | null;
  firstResponseAt?: string | null;
  actualResponseSeconds?: number | null;
  lastReplyAt?: string | null;
  lastReplyFromClient?: boolean | null;
  // Per-user read state for the triage read/unread indicator (true = read for the
  // current user). Present on the detail payload; absent on some list shapes.
  isRead?: boolean;
  /** The signed-in user's own mute on this thread. Absent = the backend does not know mutes. */
  mutedByMe?: boolean;
  /**
   * The thread carries the SUSPICIOUS verdict — the same predicate the Suspicious chip
   * claims rows by, resolved server-side from the newest inbound event (not the frozen
   * copy in `metadata.spamCheck`).
   *
   * Since 2026-09-18 suspicion is a mark, not a lane: the thread stays in its work column
   * and the UI badges it. OPTIONAL on purpose — the FE can reach production before the
   * backend that sends it, and an absent flag must read as "not marked".
   */
  isSuspicious?: boolean;
  /**
   * WHEN an agent confirmed this really is spam (SP-D1). Null while the thread is merely
   * filtered by the system, i.e. nobody has looked at it yet.
   *
   * ⛔ OPTIONAL, and absent must read as "this deployment cannot tell me" — never as "not
   * confirmed". The backend ships on a tag while this frontend deploys on merge, so a bundle
   * meets responses without the field; showing "not confirmed" for those would be a claim about
   * an agent's work that nothing told us.
   */
  /**
   * The thread is in the SPAM lane, resolved server-side from the newest inbound event — the same
   * predicate the lane and its two halves claim rows by, and NOT the frozen copy in
   * `metadata.spamCheck`, which can disagree with it.
   *
   * OPTIONAL for skew: absent means the deployment does not send it, and the caller falls back to
   * the frozen copy rather than concluding the thread is not spam.
   */
  isSpam?: boolean;
  /**
   * The category of the NEWEST classified inbound mail's spam verdict (backend 2026-11-12), e.g.
   * 'spam', 'phishing', 'promotional'. Null = that mail carries no category. OPTIONAL for skew:
   * absent means an older backend, and the caller falls back to the first mail's frozen
   * `metadata.spamCheck.category`.
   */
  latestSpamCategory?: string | null;
  spamConfirmedAt?: string | null;
  // BE returns labels UNIONed from three sources (#16). `source` lets the FE
  // render an "inherited via contact" badge so agents understand why the
  // label is showing without having to look it up. Optional for back-compat
  // with older payloads that didn't include the field.
  labels?: {
    id: number;
    name: string;
    color: string;
    source?: 'conversation' | 'ticket' | 'contact';
  }[];
  botHandled?: boolean;
  /**
   * The keyword rule that replied on this thread (`null`: none). Absent on an older backend,
   * which is the same as none.
   */
  keywordReply?: { ruleId: number; ruleName: string } | null;
  /**
   * What the thread's KB save came to. Absent on an older backend; an unknown value reads as none.
   */
  kbOutcome?: 'saved' | 'saved_cleaned' | 'nothing_saved' | 'failed' | null;
  /*
   * Thread signals (backend 2026-12-22): computed ONCE on the backend and stored on the thread;
   * the cards render them and derive nothing from the other fields. Every one is OPTIONAL for
   * skew: absent = an older backend, which shows no chip (never the old card rule).
   */
  /** The one next step: Needs review / Suggestion / Customer waits; null = nothing for us now. */
  nextStep?: NextStep | null;
  /** The spam warning: the newest email's verdict, or an agent's call until a newer email. */
  warning?: 'spam' | 'suspicious' | null;
  /** When an automatic reply was first sent on the thread (sticky); null = never. */
  autoHandledAt?: string | null;
  /** Who sent the newest automatic reply; null when none was sent. */
  autoReplyMadeBy?: SignalMadeBy | null;
  /** Who made the live prepared reply; null when there is none. */
  draftMadeBy?: SignalMadeBy | null;
  /** The stored reply was withdrawn, and why; null otherwise. */
  draftWithdrawn?: { reason: DraftWithdrawnReason; at: string } | null;
  /** An undismissed contradiction check on a thread not finished. */
  contradiction?: boolean;
  /** Lead: only where lead qualification is set up, on threads of a lead team. */
  lead?: boolean;
  // sparse: only present on spam_log fake entries
  content?: string | null;
  /**
   * WhatsApp's 24-hour send window. Present ONLY on WhatsApp conversations — absent
   * means the rule does not apply, not that it is unknown.
   */
  whatsappWindow?: WhatsAppWindow | null;
  /**
   * The thread cannot be answered from Odly at all (today: Telegram conversations
   * imported from Zendesk — the export never carried the customer's Telegram id).
   * Present only when the composer must be blocked; absent means replyable.
   */
  replyBlock?: ReplyBlock | null;
  /**
   * Who a reply goes to when the agent types no recipient: the customer's Reply-To when they set
   * one, else the requester. Email detail responses only — absent on list rows and other channels.
   */
  defaultReplyTo?: string[];
  // Which of our addresses this thread arrived at. Thread-level: the BE
  // denormalises it from the message that opened the conversation. Absent on
  // pre-existing mail and on channels with no addressing.
  recipients?: MessageRecipients | null;
};

export type MessageEvent = {
  id: number;
  conversationId: number;
  type: string;
  content: string;
  channel: ChannelType;
  authorId?: number | null;
  // The INTEGRATION's address — the From: the customer sees, e.g. info@shop.com.
  // Shared by every agent on the mailbox, so it never identifies who replied.
  authorEmail?: string | null;
  // The teammate who actually sent this reply, resolved by the BE from `authorId`
  // and only for a member of this org. NULL for AI/automated replies and for
  // anything imported from the mailbox rather than sent through the app — those
  // must fall back to a non-person label, never to someone's name.
  authorName?: string | null;
  authorUserEmail?: string | null;
  /** The sending teammate's photo key; only with `authorName`, null otherwise. */
  authorPhotoKey?: string | null;
  parentEventId?: number | null;
  processingError?: string | null;
  sentAt?: string | null;
  createdAt: string;
  updatedAt?: string;
  metadata?: Record<string, unknown> | null;
  // Per-message: a reply can be addressed differently from the message that
  // opened the thread, so this is not the same value as Message.recipients.
  recipients?: MessageRecipients | null;
  /**
   * Inbound only: who "Reply to this message" addresses — the writer's Reply-To when usable,
   * else the writer. Absent from an older backend; the per-message reply is then not offered.
   */
  replyTarget?: string[];
  /**
   * The customer WRITING (judged; not a bounce, their out-of-office, a receipt, promotional mail,
   * junk or an unadopted import; a forwarded copy counts) — the backend's one definition, sent per
   * event by the thread read. Absent from
   * an older backend: storedDraftFreshness then reads the markers itself.
   */
  customerWriting?: boolean;
  assigneeName?: string | null;
};

// NOTE: This is the app's tolerant "ticket in state" type — the loose superset
// that BOTH GET /api/tickets (TicketListItem) and GET /api/tickets/:id
// (TicketDetail) satisfy. Fields absent on one endpoint are optional here:
//   - `sender`: returned by BOTH endpoints (detail returns the full ticket row),
//     so it is required.
//   - `assigneeName`: computed only on the LIST endpoint, so optional here.
//   - `categoryName`/`assigneeName`/`metadata`: the BE sends `null`, not absent.
// For endpoint-precise shapes use `TicketListItem`/`TicketDetail` from '@/types/api'
// (generated from the backend zod contract).
export type Ticket = {
  id: number;
  title: string;
  description: string;
  sender: string;
  status: TicketStatus;
  priority: TicketPriority;
  categoryId: number | null;
  categoryName?: string | null;
  assigneeId: number | null;
  assigneeName?: string | null;
  assigneePhotoKey?: string | null;
  departmentId?: number | null;
  /**
   * Shown id without the workspace code: `SUP-T-42`, or `BIL-SUP-T-42` after a move. Optional:
   * a backend older than ticket numbers sends none (see `ticketDisplayId`).
   */
  reference?: string | null;
  externalId: string | null;
  externalUrl: string | null;
  createdAt: string;
  updatedAt: string;
  metadata?: Record<string, unknown> | null;
  labels?: { id: number; name: string; color: string }[];
  /** List only. Optional: a backend older than the counts sends neither (show "—", not 0). */
  threadCount?: number;
  owedCount?: number;
  /**
   * List only, while a search is typed: where the ticket matched (backend ticketSearchMatch.ts) —
   * its number, title, sender, or the first place holding a word with that PLAIN-TEXT passage
   * (its description, its own notes, one of its threads).
   */
  searchMatch?: TicketSearchMatch | null;
};

export type TicketSearchMatch = {
  field: 'reference' | 'title' | 'people' | 'description' | 'note' | 'thread';
  snippet?: string;
};

export type Category = {
  id: number;
  name: string;
  description: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ApiResponse<T> = {
  success: boolean;
  data?: T;
  message?: string;
  error?: string;
};

export type PaginationMeta = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasMore: boolean;
};

export type PaginatedResponse<T> = ApiResponse<{
  items: T[];
  total: number;
  page: number;
  limit: number;
}>;

export type LoginRequest = {
  email: string;
  password: string;
  // Optional — present only when the caller bypasses the multi-step picker
  // (legacy / direct API consumers). The new FE flow leaves this out.
  organizationSlug?: string;
};

export type LoginResponse = {
  // Set when the user belongs to >1 active org and must pick one to continue.
  requiresOrgSelection?: boolean;
  organizations?: Array<{ id: number; name: string; slug: string }>;

  twoFactorRequired?: boolean;
  twoFactorSetupRequired?: boolean;
  token?: string;
  user?: User;
  tempToken?: string;
};

export type CreateTicketRequest = {
  title: string;
  description: string;
  /** The thread it is created from; omitted for a ticket with no thread yet (an empty contingency). */
  messageId?: number;
  /** Required without messageId: the department the ticket is filed in. */
  departmentId?: number;
  priority?: TicketPriority;
  categoryId?: number;
  assigneeId?: number;
  syncToJira?: boolean;
};

export type UpdateTicketRequest = {
  title?: string;
  description?: string;
  status?: TicketStatus;
  priority?: TicketPriority;
  // `null` clears the category ("None"); `undefined` leaves it (A-H3).
  categoryId?: number | null;
  assigneeId?: number;
};
