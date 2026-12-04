/* eslint-disable max-lines */
// Public conversation tracking page (#20). Anonymous viewer access via the
// link they get in the per-source acknowledgment email. URL pattern:
//   /track/:orgSlug/:deptSlug/:conversationId?t=<token>
//
// orgSlug/deptSlug/conversationId in the path are cosmetic — the BE only
// validates the token query param. We still surface them in the URL so the
// link self-describes and looks trustworthy in email previews.

import { useHipaaMode } from '@/hooks/useHipaaMode';
import { HIPAA_OFF_TEXT } from '@/lib/hipaa';
import { useCallback, useEffect, useState } from 'react';
import DOMPurify from 'dompurify';
import { useParams, useSearchParams } from 'react-router-dom';
import { Textarea } from '@/components/ui/Textarea';
import { Button } from '@/components/ui/Button';
import { apiClient } from '@/lib/api-client';
import { logger } from '@/lib/logger';
import { getApiErrorMessage, getErrorStatus } from '@/lib/errorMessages';
import { formatConvId } from '@/lib/messageHelpers';
import { channelName } from '@/features/messages/shell';

type TrackingPayload = {
  // `code` and `channel` are optional: a backend before 2026-10-14 does not send them.
  organization: { name: string | null; code?: string | null };
  department: { name: string | null };
  conversation: {
    id: number;
    publicId: string | null;
    channel?: string | null;
    subject: string | null;
    status: string;
    priority: string;
    createdAt: string;
    lastReplyAt: string | null;
    resolvedAt: string | null;
    closedAt: string | null;
    slaResponseMinutes: number | null;
    firstResponseAt: string | null;
  };
  events: Array<{
    id: number;
    direction: 'customer' | 'agent';
    isAutomated: boolean;
    // Per-event channel. 'chat' marks a conversational reply replayed from an
    // escalated widget transcript (labelled "Assistant"); other channels mark
    // the one-off acknowledgment auto-reply email (labelled "Acknowledgment").
    channel: string | null;
    content: string;
    sentAt: string;
  }>;
};

// Status → human label + tone. Keep this server-state aligned with conversationStatusEnum.
const STATUS_LABELS: Record<string, { label: string; tone: 'open' | 'progress' | 'closed' }> = {
  new: { label: 'Received', tone: 'open' },
  open: { label: 'Open', tone: 'open' },
  pending: { label: 'Pending', tone: 'progress' },
  awaiting_response: { label: 'Awaiting your reply', tone: 'progress' },
  client_replied: { label: 'You replied', tone: 'progress' },
  needs_routing: { label: 'Being routed', tone: 'progress' },
  in_progress: { label: 'In progress', tone: 'progress' },
  resolved: { label: 'Resolved', tone: 'closed' },
  closed: { label: 'Closed', tone: 'closed' },
  // The customer never sees the internal word: to them a withheld message was simply received.
  filtered: { label: 'Received', tone: 'open' },
};

/** How often an open tracking page re-reads its request. */
export const TRACKING_REFRESH_MS = 60_000;

const fmtTime = (iso: string): string => {
  try {
    return new Date(iso).toLocaleString(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  } catch {
    return iso;
  }
};

// Short relative time like "2 minutes ago" / "in 3 hours". Uses
// Intl.RelativeTimeFormat so we get the customer's locale for free.
// Returns null when the timestamp is in the far past so callers can fall
// back to the absolute date.
const RELATIVE_THRESHOLDS: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ['second', 60],
  ['minute', 60],
  ['hour', 24],
  ['day', 7],
  ['week', 4],
  ['month', 12],
];

const fmtRelative = (iso: string, now: number = Date.now()): string | null => {
  try {
    const target = new Date(iso).getTime();
    if (!Number.isFinite(target)) return null;
    const diffMs = target - now;
    const absSeconds = Math.abs(diffMs) / 1000;
    if (absSeconds < 5) return 'just now';
    const sign = Math.sign(diffMs);
    let amount = absSeconds;
    let unit: Intl.RelativeTimeFormatUnit = 'second';
    for (const [nextUnit, factor] of RELATIVE_THRESHOLDS) {
      if (amount < factor) {
        unit = nextUnit;
        break;
      }
      amount = amount / factor;
      unit = nextUnit;
    }
    if (unit === 'month' && amount >= 12) return null; // > 1 year → absolute
    const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
    return rtf.format(sign * Math.round(amount), unit);
  } catch {
    return null;
  }
};

// Friendly bucket for SLA targets — keep granularity to what a customer
// actually finds useful. The backend stores per-minute resolution, but
// quoting "60 minutes" feels artificial when "within an hour" reads better.
const fmtSLAWindow = (minutes: number): string => {
  if (minutes <= 15) return 'within 15 minutes';
  if (minutes <= 60) return 'within an hour';
  if (minutes <= 4 * 60) return 'within a few hours';
  if (minutes <= 24 * 60) return 'within a day';
  if (minutes <= 3 * 24 * 60) return 'within a few days';
  const days = Math.round(minutes / (24 * 60));
  return `within ${days} days`;
};

// Auto-linkify plain-text URLs in the rendered event HTML so the
// `{{tracking_url}}` placeholder still becomes clickable even when an
// admin's template inserts it as plain text instead of wrapping it in
// `<a>` tags. Skips text already inside an `<a>` to avoid nested links.
// Whitelisted to http/https — keeps the dangerouslySetInnerHTML contract
// the same as before (only safe URL schemes ever get linked).
const URL_PATTERN = /\bhttps?:\/\/[^\s<>"']+/g;

const linkifyHtml = (html: string): string => {
  if (!html || !URL_PATTERN.test(html)) return html;
  if (typeof DOMParser === 'undefined') return html;
  try {
    const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
    const root = doc.body.firstElementChild;
    if (!root) return html;

    const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: (node) => {
        // Skip text inside <a> — don't double-link.
        let parent: Node | null = node.parentNode;
        while (parent && parent !== root) {
          if (parent.nodeName === 'A') return NodeFilter.FILTER_REJECT;
          parent = parent.parentNode;
        }
        return URL_PATTERN.test(node.nodeValue ?? '')
          ? NodeFilter.FILTER_ACCEPT
          : NodeFilter.FILTER_REJECT;
      },
    });

    const textNodes: Text[] = [];
    let current: Node | null = walker.nextNode();
    while (current) {
      textNodes.push(current as Text);
      current = walker.nextNode();
    }
    for (const node of textNodes) {
      const text = node.nodeValue ?? '';
      // Reset regex.lastIndex because /g state persists across .exec.
      URL_PATTERN.lastIndex = 0;
      const fragment = doc.createDocumentFragment();
      let last = 0;
      let match: RegExpExecArray | null;
      while ((match = URL_PATTERN.exec(text))) {
        if (match.index > last) {
          fragment.appendChild(doc.createTextNode(text.slice(last, match.index)));
        }
        const anchor = doc.createElement('a');
        anchor.setAttribute('href', match[0]);
        anchor.setAttribute('target', '_blank');
        anchor.setAttribute('rel', 'noopener noreferrer');
        anchor.textContent = match[0];
        fragment.appendChild(anchor);
        last = match.index + match[0].length;
      }
      if (last < text.length) {
        fragment.appendChild(doc.createTextNode(text.slice(last)));
      }
      node.parentNode?.replaceChild(fragment, node);
    }
    return root.innerHTML;
  } catch {
    return html;
  }
};

/**
 * Client-side allowlist for event HTML. Mirrors the tag set the BE's `PUBLIC_SANITIZE_OPTS`
 * lets through and the attribute policy of the app's own thread sanitiser
 * (`THREAD_SANITIZE`): links only over http(s), no inline styles, no handlers.
 *
 * ⛔ DO NOT bring this page in line with `sanitizeEmailHtml`, which is what the THREAD now uses
 * for sender mail (inline `style` subset, proxied images). It was considered for that change on
 * 2026-09-19 and deliberately left out, on three grounds:
 *   · this allowlist has no `img` at all, so the broken-image defect never existed here;
 *   · the page is PUBLIC and unauthenticated — adopting the email renderer would ADD remote
 *     image rendering to an anonymous surface, which is a new abuse surface, not a fix;
 *   · there is no event id here to build a per-message image-proxy url from, and that id is
 *     what scopes the proxy guard.
 * `THREAD_SANITIZE` itself is unchanged and still backs the thread's no-`eventId` fallback, so
 * the sentence above remains accurate — it is just no longer the whole story of the thread.
 */
const TRACKING_SANITIZE = {
  ALLOWED_TAGS: [
    'a',
    'b',
    'br',
    'div',
    'em',
    'h1',
    'h2',
    'h3',
    'h4',
    'h5',
    'h6',
    'hr',
    'i',
    'li',
    'ol',
    'p',
    'pre',
    'span',
    'strong',
    'table',
    'tbody',
    'td',
    'th',
    'thead',
    'tr',
    'u',
    'ul',
    'blockquote',
    'code',
  ],
  ALLOWED_ATTR: ['href', 'title', 'target', 'rel'],
  FORBID_ATTR: ['style', 'class', 'id'],
  ALLOWED_URI_REGEXP: /^https?:/i,
};

/**
 * The HTML that reaches `dangerouslySetInnerHTML` for a timeline event.
 *
 * This was the one sink in `src/` that trusted its input: the other seven all pass through
 * `DOMPurify.sanitize`, and this one rendered `linkifyHtml(event.content)` as-is on the
 * strength of the BE having sanitised it. A public page must not depend on that being
 * true of every backend version and every write path — `sanitize` here is the last line,
 * and it costs nothing when the BE already did its job.
 */
export const renderEventHtml = (content: string): string =>
  DOMPurify.sanitize(linkifyHtml(content), TRACKING_SANITIZE);

type ReplyState = { kind: 'idle' } | { kind: 'submitting' } | { kind: 'error'; message: string };

// Mock payload used when the page is opened in preview mode (no conv id +
// no token). Lets designers / sales screenshot the customer-facing view
// without provisioning a real conv + token pair. Timestamps are computed
// at module-load time so the "X minutes ago" relative labels render
// realistically.
const buildPreviewData = (): TrackingPayload => {
  const now = Date.now();
  const hour = 60 * 60 * 1000;
  return {
    organization: { name: 'Arasaka' },
    department: { name: 'Customer Support' },
    conversation: {
      id: 0,
      publicId: 'SUP-42',
      subject: 'Order #A-4471 — Kiroshi Mk.3 optics delivery?',
      status: 'awaiting_response',
      priority: 'medium',
      createdAt: new Date(now - 4 * hour).toISOString(),
      lastReplyAt: new Date(now - 0.5 * hour).toISOString(),
      resolvedAt: null,
      closedAt: null,
      slaResponseMinutes: 60,
      firstResponseAt: new Date(now - 3.5 * hour).toISOString(),
    },
    events: [
      {
        id: 1,
        direction: 'customer',
        isAutomated: false,
        channel: 'email',
        content:
          "Hi — I ordered a set of Kiroshi Mk.3 optics on Tuesday (order #A-4471) and haven't had a dispatch notice yet. Could you check where it is?",
        sentAt: new Date(now - 4 * hour).toISOString(),
      },
      {
        id: 2,
        direction: 'agent',
        isAutomated: true,
        channel: 'email',
        content:
          "Thanks — we've logged your request and an agent will follow up shortly. You can watch for updates right here on this page.",
        sentAt: new Date(now - 4 * hour + 5000).toISOString(),
      },
      {
        id: 3,
        direction: 'agent',
        isAutomated: false,
        channel: 'email',
        content:
          "Hi! Your order cleared the warehouse this morning and ships today — you'll get a courier tracking code within 24 hours. Anything else I can line up for you?",
        sentAt: new Date(now - 0.5 * hour).toISOString(),
      },
    ],
  };
};

/**
 * Copy for a failed customer reply. Exported so it can be tested against the error
 * the api-client actually throws: this ladder read `err.response.status`, which the
 * interceptor never produces, so a closed request and a rate limit both rendered as
 * "Something went wrong… please try again" — and a customer with a closed request
 * has no reason not to keep retrying.
 */
export const describeReplyFailure = (err: unknown): string => {
  // The server already shapes 4xx error envelopes with safe copy, so prefer its own.
  const apiError = getApiErrorMessage(err);
  if (apiError) return apiError;
  const status = getErrorStatus(err);
  if (status === 429) return "You've sent quite a few replies recently. Wait a bit and try again.";
  if (status === 409) return 'This request is closed. Email us back to start a new one.';
  return 'Something went wrong sending your reply. Please try again.';
};

/**
 * The request behind this link was merged into another one (BE answers 404 `reason: 'merged'`).
 * Owner decision 2026-09-24: say so, and show nothing of the other request — after a wrong merge
 * it is someone else's conversation. `.data` is the untouched response body (api-client).
 */
export const isMergedAwayError = (err: unknown): boolean =>
  getErrorStatus(err) === 404 &&
  (err as { data?: { reason?: unknown } } | null)?.data?.reason === 'merged';

export const TrackingPage = () => {
  const { conversationId } = useParams<{ conversationId: string }>();
  const [searchParams] = useSearchParams();
  const token = searchParams.get('t');
  // Preview mode: no conv id in path AND no token in query. Renders mocked
  // data + a banner instead of fetching. Lets the design/demo URL
  // /track/:orgSlug/:deptSlug show the customer-facing template without
  // needing a real conversation provisioned.
  const isPreview = !conversationId && !token;

  const [state, setState] = useState<
    | { kind: 'loading' }
    | { kind: 'error'; message: string }
    | { kind: 'merged' }
    | { kind: 'ok'; data: TrackingPayload }
  >({ kind: 'loading' });

  const hipaaMode = useHipaaMode();
  const [replyText, setReplyText] = useState('');
  const [replyState, setReplyState] = useState<ReplyState>({ kind: 'idle' });

  // Pull from the loaded payload — we need this in the handler closure so we
  // can refetch + ID the conv after a successful reply.
  // Returns true when the state was refreshed, false when the refetch failed.
  // The boolean is consumed by submitReply so we don't blow the customer's
  // typed text away on a transient refetch error — see G2 below.
  const refetch = useCallback((): Promise<boolean> => {
    if (!token) return Promise.resolve(false);
    return apiClient
      .get<{ success: boolean; data: TrackingPayload; error?: string }>(
        `/api/track/${encodeURIComponent(token)}`
      )
      .then((response) => {
        if (response.data.success && response.data.data) {
          setState({ kind: 'ok', data: response.data.data });
          return true;
        }
        return false;
      })
      .catch((err: unknown) => {
        // Merged while the page was open: switch to the notice rather than keep showing a
        // request that no longer exists on its own.
        if (isMergedAwayError(err)) {
          setState({ kind: 'merged' });
          return false;
        }
        logger.warn('[TrackingPage] refetch failed', err);
        return false;
      });
  }, [token]);

  const submitReply = async (): Promise<void> => {
    if (!token) return;
    const trimmed = replyText.trim();
    if (!trimmed) return;
    if (trimmed.length > 4000) {
      setReplyState({ kind: 'error', message: 'Reply is too long (max 4,000 characters).' });
      return;
    }
    setReplyState({ kind: 'submitting' });
    try {
      const response = await apiClient.post<{
        success: boolean;
        data?: { eventId: number; sentAt: string };
        error?: string;
      }>(`/api/track/${encodeURIComponent(token)}/reply`, { content: trimmed });
      if (!response.data.success) {
        setReplyState({
          kind: 'error',
          message: response.data.error ?? 'Could not send your reply.',
        });
        return;
      }
      // The server has accepted the reply at this point. Refresh BEFORE
      // clearing the textarea so:
      //   - if refresh succeeds the new event is already in the timeline
      //     when the box empties (no flicker, no "did it go through?"
      //     moment)
      //   - if refresh fails we still clear (the reply IS sent — keeping
      //     the text invites duplicate submits) but show a notice so the
      //     customer knows to reload to see the latest state.
      const refetchOk = await refetch();
      setReplyText('');
      setReplyState(
        refetchOk
          ? { kind: 'idle' }
          : {
              kind: 'error',
              message:
                'Your reply was sent, but the page could not refresh. Please reload to see the latest.',
            }
      );
    } catch (err: unknown) {
      if (isMergedAwayError(err)) {
        setState({ kind: 'merged' });
        return;
      }
      logger.warn('[TrackingPage] reply submit failed', err);
      setReplyState({ kind: 'error', message: describeReplyFailure(err) });
    }
  };

  useEffect(() => {
    // HIPAA mode: tracking is off, so nothing is asked for.
    if (hipaaMode) return;
    // Preview mode short-circuits the fetch — render the mock payload so
    // designers/sales can demo the page at /track/:orgSlug/:deptSlug.
    if (isPreview) {
      setState({ kind: 'ok', data: buildPreviewData() });
      return;
    }
    if (!token) {
      setState({ kind: 'error', message: 'This link is missing its token.' });
      return;
    }
    let cancelled = false;
    apiClient
      .get<{ success: boolean; data: TrackingPayload; error?: string }>(
        `/api/track/${encodeURIComponent(token)}`
      )
      .then((response) => {
        if (cancelled) return;
        if (response.data.success && response.data.data) {
          setState({ kind: 'ok', data: response.data.data });
        } else {
          setState({ kind: 'error', message: response.data.error ?? 'Not found' });
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (isMergedAwayError(err)) {
          setState({ kind: 'merged' });
          return;
        }
        logger.warn('[TrackingPage] fetch failed', err);
        // Avoid leaking server internals; treat anything non-2xx as not-found.
        setState({
          kind: 'error',
          message:
            'This tracking link is invalid or has expired. Please reply to your original email if you still need help.',
        });
      });
    return () => {
      cancelled = true;
    };
  }, [token, conversationId, isPreview, hipaaMode]);

  /**
   * Keep the page current while it is open.
   *
   * ⛔ It used to fetch ONCE and still told the customer "no need to refresh" and "this page
   * updates as your request progresses" — an agent's reply never appeared until a manual reload.
   * Now: every TRACKING_REFRESH_MS while the tab is visible, and at once when it becomes visible
   * again. A failed refresh keeps the last good state (refetch only sets state on success), and
   * the reply box's text lives in its own state, so a refresh never eats what is being typed.
   */
  const loaded = state.kind === 'ok';
  useEffect(() => {
    if (hipaaMode || isPreview || !token || !loaded) return;
    const refreshIfVisible = () => {
      if (document.visibilityState === 'visible') void refetch();
    };
    const interval = window.setInterval(refreshIfVisible, TRACKING_REFRESH_MS);
    document.addEventListener('visibilitychange', refreshIfVisible);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', refreshIfVisible);
    };
  }, [hipaaMode, isPreview, token, loaded, refetch]);

  if (hipaaMode) {
    return (
      <div className="surface-light flex justify-center items-center px-4 min-h-screen bg-background">
        <div className="w-full max-w-md p-6 text-center bg-card rounded-lg shadow-sm">
          <h1 className="font-display text-lg font-medium text-foreground">{HIPAA_OFF_TEXT}</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            This page is not available. Reply to our email if you need help.
          </p>
        </div>
      </div>
    );
  }

  if (state.kind === 'loading') {
    return (
      <div className="surface-light flex justify-center items-center min-h-screen bg-background">
        <p className="text-sm text-muted-foreground">Loading…</p>
      </div>
    );
  }

  if (state.kind === 'merged') {
    // Same always-light card as the error below (see its note on why). Deliberately names
    // nothing of the request it was merged into.
    return (
      <div className="surface-light flex justify-center items-center px-4 min-h-screen bg-background">
        <div className="w-full max-w-md p-6 text-center bg-card rounded-lg shadow-sm">
          <h1 className="font-display text-lg font-medium text-foreground">
            This request was combined with another one
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            We merged it with a related request so everything is handled in one place. Reply to any
            of our emails if you need us — your message will still reach us.
          </p>
        </div>
      </div>
    );
  }

  if (state.kind === 'error') {
    return (
      <div className="surface-light flex justify-center items-center px-4 min-h-screen bg-background">
        {/*
          ⛔ LITERAL colours, never `text-foreground`/`text-muted-foreground`. This page is
          public and always light — every other surface on it is hard-coded the same way, and
          there is no dark background to pair a dark-theme text token with. These three classes
          were theme tokens until 2026-09-13, so a visitor whose browser had the app's theme
          stored (any agent who has used the app here) got `--foreground` = 210 40% 98% ON
          WHITE: measured contrast 1.05:1, against 20.01:1 with the class removed. The heading
          was invisible.
        */}
        <div className="w-full max-w-md p-6 text-center bg-card rounded-lg shadow-sm">
          <h1 className="font-display text-lg font-medium text-foreground">
            Tracking link unavailable
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">{state.message}</p>
        </div>
      </div>
    );
  }

  const { organization, department, conversation, events } = state.data;

  // 5-stage timeline matching the Request-tracking design. Each stage is
  // derived purely from the existing payload + event list — no new BE field
  // needed:
  //   - Received: always (the conversation exists)
  //   - Reviewed & categorized: bot_reply landed (the ack template fires
  //     after spam/intent classification, so its presence proves triage ran)
  //   - In progress: first non-automated agent event
  //   - Awaiting your reply: the latest event is from a human agent and the
  //     conversation is in `awaiting_response` server-state
  //   - Resolved: `resolvedAt || closedAt`
  const firstBotReplyAt =
    events.find((event) => event.direction === 'agent' && event.isAutomated)?.sentAt ?? null;
  const firstHumanReplyAt =
    events.find((event) => event.direction === 'agent' && !event.isAutomated)?.sentAt ?? null;
  const closedAt = conversation.resolvedAt ?? conversation.closedAt;

  // An agent counts as "working on it" if they've actually replied OR if the
  // server-side status has been explicitly moved to a working state (the
  // agent set it to `in_progress` / `pending` from the admin UI without yet
  // sending a reply). Falls back to `firstResponseAt` then `lastReplyAt`
  // then `createdAt` for the timestamp so the stage always has SOMETHING to
  // print when it's reached.
  const WORKING_STATUSES = ['in_progress', 'pending', 'awaiting_response', 'client_replied'];
  const isWorkingStatus = WORKING_STATUSES.includes(conversation.status);
  const inProgressReachedAt =
    firstHumanReplyAt ??
    conversation.firstResponseAt ??
    (isWorkingStatus ? (conversation.lastReplyAt ?? conversation.createdAt) : null) ??
    // If the conv was resolved/closed but we never saw a reply OR a working
    // status, someone still must have touched it to close it — back-infer
    // the in-progress stage from the resolution timestamp so the stepper
    // doesn't read as "received → resolved with a magic skip".
    closedAt ??
    null;

  const awaitingReplyAt =
    conversation.status === 'awaiting_response'
      ? (firstHumanReplyAt ?? conversation.firstResponseAt ?? conversation.lastReplyAt)
      : null;

  const timeline = [
    {
      key: 'received',
      label: 'Request received',
      desc: `We got your message and created this request.`,
      reachedAt: conversation.createdAt,
    },
    {
      key: 'reviewed',
      label: 'Reviewed & categorized',
      desc: department.name ? `Routed to ${department.name}.` : `We've sorted your request.`,
      // Routing happens when the message is saved, so a known team means it was sorted on arrival —
      // it used to wait for an acknowledgment auto-reply, which a workspace may never send.
      reachedAt:
        firstBotReplyAt ??
        (department.name ? conversation.createdAt : null) ??
        conversation.firstResponseAt ??
        null,
    },
    {
      key: 'in_progress',
      label: 'In progress',
      desc: `Our support team is looking into it.`,
      reachedAt: inProgressReachedAt,
    },
    {
      key: 'awaiting',
      label: 'Awaiting your reply',
      desc: awaitingReplyAt
        ? `We've answered and are waiting to hear from you.`
        : `If we need more details, we'll ask here and email you.`,
      reachedAt: awaitingReplyAt,
    },
    {
      key: 'resolved',
      label: 'Resolved',
      desc: `We'll confirm the fix and close out the request.`,
      reachedAt: closedAt,
    },
  ];
  const isResolved = !!closedAt;

  // Status-hero headline + sub-copy. Match the customer-facing tone of the
  // design — plain language, no internal jargon.
  // The ball is in the customer's court. The badge already says "Awaiting your reply"; the
  // headline used to say "We're working on your request" beside it.
  const isAwaitingCustomer = !isResolved && awaitingReplyAt !== null;
  const heroHeadline = isResolved
    ? 'Your request is resolved'
    : isAwaitingCustomer
      ? "We've replied — over to you"
      : firstHumanReplyAt
        ? "We're working on your request"
        : 'We got your message';
  // Only what the product does: agent replies are emailed; nothing is sent on a status change.
  const heroSub = isResolved
    ? "Need anything else? Reply below and we'll reopen this request."
    : isAwaitingCustomer
      ? "Our team has answered below. Reply here if you need anything else — we'll pick it back up."
      : firstHumanReplyAt
        ? "Our support team is on it. We'll email you when we reply, and this page refreshes on its own."
        : `Thanks — we've received this and a team member will pick it up shortly. We'll email you when we reply.`;

  // Reference number: stable, customer-facing identifier. Prefer the org-scoped
  // publicId ('SUP-42') once stamped; fall back to the int-padded REQ-style id
  // for legacy convs that pre-date the public-id rollout (will disappear once
  // the backfill covers all rows + the NOT NULL constraint lands).
  // The SAME reference the app shows (`BRI-SUP-18`, formatConvId), so the number a customer
  // quotes is the one an agent searches for; it read `#SUP-18` (demo, 2026-10-14). Without the
  // workspace code (an older backend) it is the bare `SUP-18`, as the app shows it then.
  const referenceNumber = conversation.publicId
    ? formatConvId(conversation, organization.code)
    : `#REQ-${conversation.id.toString().padStart(4, '0')}`;

  // The request's own channel. It printed "Email" for EVERY request, a chat-widget one included
  // (demo, 2026-10-14). An older backend sends no conversation channel: the customer's first
  // message's channel then, and no row at all when neither is known.
  const inboundChannel =
    channelName(
      conversation.channel ?? events.find((event) => event.direction === 'customer')?.channel
    ) || null;

  return (
    <div
      /**
       * ⛔ `surface-light` is load-bearing, not decoration. This page is opened by a
       * CUSTOMER without auth, and any visitor who has used the app carries `.dark`
       * on <html> — so when this page used theme tokens its heading rendered at
       * 1.05:1, i.e. invisible. The ~40 hardcoded hsl() literals that used to be
       * here were the fix; the scope is the same fix without giving up tokens.
       * It re-declares the light values AND paints its own ink and ground, because
       * `color` is inherited from outside the scope.
       */
      className="surface-light min-h-screen bg-background text-foreground font-sans"
    >
      {isPreview && (
        <div className="bg-warning-muted border-b border-warning-line text-warning text-xs px-5 py-2 text-center">
          <strong>Preview mode</strong> — showing sample data. Real customer tracking links include
          a conversation id and token (
          <code className="font-mono">
            /track/&lt;org&gt;/&lt;dept&gt;/&lt;id&gt;?t=&lt;token&gt;
          </code>
          ).
        </div>
      )}
      {/* Top bar */}
      <header className="border-b border-border bg-card">
        <div className="max-w-5xl mx-auto px-5 h-16 flex items-center gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-md bg-primary text-primary-foreground flex items-center justify-center text-sm font-bold">
              {organization.name?.[0]?.toUpperCase() ?? 'O'}
            </div>
            <span className="font-semibold tracking-tight text-[15px]">
              {organization.name ?? 'Support'}
            </span>
          </div>
          <div className="ml-auto flex items-center gap-2 text-sm text-muted-foreground">
            <span className="hidden sm:inline">Request</span>
            <span className="font-mono font-medium text-foreground bg-background border border-border rounded-md px-2 py-0.5 text-[13px]">
              {referenceNumber}
            </span>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-5 py-8">
        {/* Status hero */}
        <section className="bg-card border border-border rounded-xl p-6 sm:p-7 mb-6">
          <div className="flex flex-col sm:flex-row sm:items-start gap-5">
            <div className="flex-shrink-0">
              <div
                className={`w-12 h-12 rounded-full flex items-center justify-center ${
                  isResolved ? 'bg-success-muted text-success' : 'bg-primary-muted text-primary'
                }`}
              >
                {isResolved ? (
                  <svg
                    width="24"
                    height="24"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                ) : (
                  <svg
                    width="24"
                    height="24"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <circle cx="12" cy="12" r="9" />
                    <polyline points="12 7 12 12 15 14" />
                  </svg>
                )}
              </div>
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-1">
                <span
                  className={`font-display text-xs font-semibold uppercase tracking-[0.09em] px-2 py-0.5 rounded-full ${
                    isResolved ? 'text-success bg-success-muted' : 'text-primary bg-primary-muted'
                  }`}
                >
                  {STATUS_LABELS[conversation.status]?.label ?? conversation.status}
                </span>
              </div>
              <h1 className="font-display text-xl sm:text-2xl font-semibold tracking-tight">
                {heroHeadline}
              </h1>
              <p className="text-muted-foreground mt-1.5 text-[15px] leading-relaxed">{heroSub}</p>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 mt-4 text-sm">
                {!isResolved &&
                  !firstHumanReplyAt &&
                  typeof conversation.slaResponseMinutes === 'number' && (
                    <div className="flex items-center gap-1.5 text-muted-foreground">
                      <svg
                        width="15"
                        height="15"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <circle cx="12" cy="12" r="9" />
                        <polyline points="12 7 12 12 15 14" />
                      </svg>
                      Expected reply{' '}
                      <span className="text-foreground font-medium">
                        {fmtSLAWindow(conversation.slaResponseMinutes)}
                      </span>
                    </div>
                  )}
                <div className="flex items-center gap-1.5 text-muted-foreground">
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                    <circle cx="12" cy="7" r="4" />
                  </svg>
                  Handled by{' '}
                  <span className="text-foreground font-medium">
                    {department.name
                      ? /\bteam$/i.test(department.name.trim())
                        ? `the ${department.name}`
                        : `the ${department.name} team`
                      : 'our support team'}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        <div className="grid lg:grid-cols-[1fr_300px] gap-6">
          {/* Left column */}
          <div className="space-y-6 min-w-0">
            {/* Progress stepper */}
            <section className="bg-card border border-border rounded-xl p-6">
              <h2 className="font-display text-sm font-semibold mb-5">Progress</h2>
              <ol className="relative">
                {timeline.map((stage, idx) => {
                  // Reached = this specific stage actually has a reachedAt
                  // timestamp. Don't infer that earlier stages are "reached"
                  // just because a later stage is, because the conversation
                  // can skip stages (e.g., closed without an agent reply).
                  const reached = !!stage.reachedAt;
                  // Current = where the request is waiting ON THE CUSTOMER right now. It used to
                  // point at the next UNREACHED stage, which renders the empty circle first — the
                  // ring never showed, and "Awaiting your reply" was drawn as a finished step.
                  const isCurrent = stage.key === 'awaiting' && reached && isAwaitingCustomer;
                  const isLast = idx === timeline.length - 1;
                  const stageTime = stage.reachedAt
                    ? (fmtRelative(stage.reachedAt) ?? fmtTime(stage.reachedAt))
                    : null;
                  return (
                    <li
                      key={stage.key}
                      data-stage={stage.key}
                      data-state={!reached ? 'pending' : isCurrent ? 'current' : 'done'}
                      className={`flex gap-3.5 relative ${isLast ? '' : 'pb-6'}`}
                    >
                      {!isLast && (
                        <div
                          aria-hidden="true"
                          className={`absolute left-[11px] top-6 bottom-0 w-px ${
                            // Connector lights up only when BOTH this stage
                            // and the next stage are reached — gaps stay gray
                            // so a skipped stage reads as actually skipped.
                            reached && timeline[idx + 1].reachedAt ? 'bg-primary' : 'bg-border'
                          }`}
                        />
                      )}
                      {!reached ? (
                        <div
                          aria-hidden="true"
                          className="relative z-10 w-6 h-6 rounded-full bg-card border-2 border-border flex-shrink-0"
                        />
                      ) : isCurrent ? (
                        <div
                          aria-hidden="true"
                          className="relative z-10 w-6 h-6 rounded-full bg-primary text-primary-foreground flex items-center justify-center flex-shrink-0 ring-4 ring-muted"
                        >
                          <span className="w-2 h-2 rounded-full bg-card" />
                        </div>
                      ) : (
                        <div
                          aria-hidden="true"
                          className="relative z-10 w-6 h-6 rounded-full bg-primary text-primary-foreground flex items-center justify-center flex-shrink-0"
                        >
                          <svg
                            width="13"
                            height="13"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="3"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <polyline points="20 6 9 17 4 12" />
                          </svg>
                        </div>
                      )}
                      <div className="flex-1 -mt-0.5">
                        <div className="flex items-baseline justify-between gap-2">
                          <p
                            className={`text-[15px] ${
                              isCurrent ? 'font-semibold' : 'font-medium'
                            } ${reached ? '' : 'text-muted-foreground'}`}
                          >
                            {stage.label}
                          </p>
                          {stageTime && (
                            <span
                              className="text-xs text-muted-foreground whitespace-nowrap"
                              title={stage.reachedAt ? fmtTime(stage.reachedAt) : undefined}
                            >
                              {isCurrent ? 'Now' : stageTime}
                            </span>
                          )}
                        </div>
                        <p className="text-sm text-muted-foreground mt-0.5">{stage.desc}</p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </section>

            {/* Conversation */}
            <section className="bg-card border border-border rounded-xl p-6">
              <h2 className="font-display text-sm font-semibold mb-4">Thread</h2>
              <div className="space-y-4">
                {events.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No messages yet.</p>
                ) : (
                  events.map((event) => {
                    const isCustomer = event.direction === 'customer';
                    // An automated agent event is an "Assistant" reply when it
                    // came through the chat channel (an escalated widget
                    // transcript); otherwise it's the one-off acknowledgment
                    // auto-reply email. Both are stored as bot_reply, so we lean
                    // on the per-event channel to tell them apart.
                    const isAssistant = event.isAutomated && event.channel === 'chat';
                    const time = fmtRelative(event.sentAt) ?? fmtTime(event.sentAt);
                    const senderLabel = isCustomer
                      ? 'You'
                      : isAssistant
                        ? 'Assistant'
                        : event.isAutomated
                          ? 'Acknowledgment'
                          : 'Support';
                    // Conventional chat layout: the viewer ("You") sits on the
                    // right in a filled bubble; support/assistant sits on the
                    // left in a neutral bubble.
                    const avatarInitial = isCustomer
                      ? 'You'
                      : isAssistant
                        ? 'A'
                        : event.isAutomated
                          ? 'A'
                          : 'S';
                    return (
                      <div
                        key={event.id}
                        className={`flex gap-3 ${isCustomer ? 'flex-row-reverse' : ''}`}
                      >
                        <div
                          className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold flex-shrink-0 ${
                            isCustomer
                              ? 'bg-primary text-primary-foreground'
                              : 'bg-background border border-border text-muted-foreground'
                          }`}
                          aria-hidden="true"
                        >
                          {avatarInitial}
                        </div>
                        <div
                          className={`flex-1 min-w-0 flex flex-col ${
                            isCustomer ? 'items-end' : ''
                          }`}
                        >
                          <div
                            className={`flex items-baseline gap-2 mb-1 ${
                              isCustomer ? 'flex-row-reverse' : ''
                            }`}
                          >
                            <span className="text-sm font-medium">{senderLabel}</span>
                            <span
                              className="text-xs text-muted-foreground"
                              title={fmtTime(event.sentAt)}
                            >
                              {time}
                            </span>
                          </div>
                          <div
                            className={`text-[15px] leading-relaxed px-3.5 py-2.5 rounded-lg max-w-[92%] prose prose-sm prose-a:underline ${
                              isCustomer
                                ? 'bg-primary text-primary-foreground rounded-tr-sm prose-invert prose-a:text-primary-foreground'
                                : 'bg-background border border-border rounded-tl-sm prose-a:text-primary'
                            }`}
                            dangerouslySetInnerHTML={{ __html: renderEventHtml(event.content) }}
                          />
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/*
                Shown on a resolved request too: a reply from here reopens it, exactly as an
                emailed reply does (BE `REOPENABLE_STATUSES`). It used to be hidden, with the
                customer told to go and find their confirmation email instead.
              */}
              <div className="mt-5 pt-5 border-t border-border">
                <label htmlFor="tracking-reply" className="text-sm font-medium mb-2 block">
                  {isResolved ? 'Reply to reopen this request' : 'Add to this request'}
                </label>
                <div
                  className={`rounded-lg border transition ${
                    replyState.kind === 'error'
                      ? 'border-destructive focus-within:ring-2 focus-within:ring-destructive/20'
                      : 'border-border focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20'
                  }`}
                >
                  <Textarea
                    id="tracking-reply"
                    rows={3}
                    maxLength={4000}
                    value={replyText}
                    disabled={replyState.kind === 'submitting'}
                    onChange={(ev) => {
                      setReplyText(ev.target.value);
                      if (replyState.kind === 'error') setReplyState({ kind: 'idle' });
                    }}
                    onKeyDown={(ev) => {
                      if ((ev.metaKey || ev.ctrlKey) && ev.key === 'Enter') {
                        ev.preventDefault();
                        void submitReply();
                      }
                    }}
                    placeholder="Reply, add details, or context that helps us answer…"
                    className="px-3.5 py-2.5 text-[15px] bg-transparent border-0 resize-none rounded-lg disabled:opacity-60"
                  />
                  <div className="flex items-center gap-2 px-3 py-2 border-t border-border">
                    <span className="text-xs text-muted-foreground">
                      {replyText.length > 0
                        ? `${replyText.length.toLocaleString()} / 4,000`
                        : 'Your reply goes straight to our team.'}
                    </span>
                    <Button
                      type="button"
                      variant="primary"
                      onClick={() => void submitReply()}
                      disabled={replyState.kind === 'submitting' || replyText.trim().length === 0}
                      className="ml-auto bg-primary text-primary-foreground text-sm font-medium px-4 py-1.5 h-auto rounded-md hover:bg-primary/90 transition data-[inactive]:opacity-40 data-[inactive]:cursor-not-allowed"
                    >
                      {replyState.kind === 'submitting' ? 'Sending…' : 'Send'}
                    </Button>
                  </div>
                </div>
                {replyState.kind === 'error' && (
                  <p className="mt-2 text-xs text-destructive">{replyState.message}</p>
                )}
              </div>
            </section>
          </div>

          {/* Right column — details */}
          <aside className="space-y-6">
            <section className="bg-card border border-border rounded-xl p-5">
              <h2 className="font-display text-sm font-semibold mb-4">Request details</h2>
              <dl className="space-y-3 text-sm">
                <div className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">Reference</dt>
                  <dd className="font-mono font-medium">{referenceNumber}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">Submitted</dt>
                  <dd className="font-medium text-right" title={fmtTime(conversation.createdAt)}>
                    {new Date(conversation.createdAt).toLocaleDateString(undefined, {
                      year: 'numeric',
                      month: 'short',
                      day: 'numeric',
                    })}
                  </dd>
                </div>
                {inboundChannel && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">Channel</dt>
                    <dd className="font-medium">{inboundChannel}</dd>
                  </div>
                )}
                {department.name && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">Team</dt>
                    <dd className="font-medium">{department.name}</dd>
                  </div>
                )}
                {conversation.priority &&
                  conversation.priority !== 'low' &&
                  conversation.priority !== 'medium' && (
                    <div className="flex justify-between gap-3">
                      <dt className="text-muted-foreground">Priority</dt>
                      <dd
                        className={`font-medium capitalize ${
                          conversation.priority === 'critical' ? 'text-destructive' : 'text-warning'
                        }`}
                      >
                        {conversation.priority}
                      </dd>
                    </div>
                  )}
                {firstHumanReplyAt && (
                  <div className="flex justify-between gap-3 pt-3 border-t border-border">
                    <dt className="text-muted-foreground">First reply</dt>
                    <dd className="font-medium text-right" title={fmtTime(firstHumanReplyAt)}>
                      {fmtRelative(firstHumanReplyAt) ?? fmtTime(firstHumanReplyAt)}
                    </dd>
                  </div>
                )}
              </dl>
            </section>

            <section className="bg-card border border-border rounded-xl p-5">
              <h2 className="font-display text-sm font-semibold mb-2">Prefer email?</h2>
              <p className="text-sm text-muted-foreground mb-3">
                Reply to any email from us about this request — it lands here too.
              </p>
            </section>

            <p className="text-xs text-muted-foreground px-1 leading-relaxed">
              This page refreshes on its own while it's open. Bookmark it to check back anytime —
              we'll email you when we reply.
            </p>
          </aside>
        </div>
      </main>

      <footer className="border-t border-border mt-10">
        <div className="max-w-5xl mx-auto px-5 py-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-sm text-muted-foreground">
          <span>
            © {new Date().getFullYear()} {organization.name ?? 'odly'} · Support
          </span>
        </div>
      </footer>
    </div>
  );
};
