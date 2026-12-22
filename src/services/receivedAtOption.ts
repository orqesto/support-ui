/**
 * One "Received at" option, and the normalisation that makes two wire shapes into one.
 *
 * The backend answers `string[]` by default and a richer object list under `detailed=1`,
 * which an older backend simply ignores. Both land here rather than at the render site:
 * the frontend deploys on merge while the backend ships on a tag, so the two shapes
 * coexist in production for real, and a field the caller does not defend becomes a white
 * screen the first time a deploy lands out of order.
 */

export type ReceivedAtOption = {
  address: string;
  /**
   * The mailbox is configured with this address, or has declared it as an alias.
   * These lead the list — a real workspace's ten aliases were otherwise buried among
   * eighty-eight customer addresses that had merely been cc'd or replied to.
   */
  ours: boolean;
  conversations: number;
  /**
   * How many of those conversations our OWN receiving server recorded this address
   * accepting — the one recipient field a sender cannot influence. Zero means it was
   * only ever seen in To/Cc, which is the sender's claim. An address with volume and no
   * deliveries is a correspondent; one with deliveries is a mailbox of ours.
   */
  deliveredConversations: number;
};

/**
 * What the workspace has to filter by (`signals`, a sibling of `data` on the same response): a
 * filter for a signal the workspace never had is not offered. `null` when the field is absent —
 * an older backend, which knows none of the new filter values.
 */
export type ReceivedAtSignals = {
  keywordReply: boolean;
  kbOutcome: boolean;
  mergedThreads: boolean;
  alsoMatched: boolean;
  /**
   * Lead qualification is set up (a live lead team). Sent only by a backend that serves the thread
   * signals (2026-12-22): its presence is how the filters tell that backend from an older one.
   */
  lead?: boolean;
};

/** Every signal on: the answer for a failed read (error, non-2xx, timeout), as the backend does. */
export const ALL_RECEIVED_AT_SIGNALS: ReceivedAtSignals = {
  keywordReply: true,
  kbOutcome: true,
  mergedThreads: true,
  alsoMatched: true,
  lead: true,
};

/** A field that is there but not `false` counts as present: a filter is offered, never hidden. */
export const normaliseReceivedAtSignals = (raw: unknown): ReceivedAtSignals | null => {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const signals = raw as Record<string, unknown>;
  return {
    keywordReply: signals.keywordReply !== false,
    kbOutcome: signals.kbOutcome !== false,
    mergedThreads: signals.mergedThreads !== false,
    alsoMatched: signals.alsoMatched !== false,
    // Kept absent when absent: an older backend that sends `signals` without it.
    ...(typeof signals.lead === 'boolean' ? { lead: signals.lead } : {}),
  };
};

const asNumber = (value: unknown): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
};

const asString = (value: unknown): string => (typeof value === 'string' ? value : '');

/** Accepts either wire shape; drops anything without a usable address. */
export const normaliseReceivedAtOptions = (rows: unknown): ReceivedAtOption[] => {
  if (!Array.isArray(rows)) return [];
  return rows
    .map((row): ReceivedAtOption => {
      if (typeof row === 'string') {
        return { address: row, ours: false, conversations: 0, deliveredConversations: 0 };
      }
      const raw = (row ?? {}) as Record<string, unknown>;
      return {
        address: asString(raw.address),
        ours: raw.ours === true,
        conversations: asNumber(raw.conversations),
        deliveredConversations: asNumber(raw.deliveredConversations),
      };
    })
    .filter((row) => row.address.length > 0);
};

/**
 * The trailing detail shown against an option.
 *
 * Empty when the backend predates `detailed=1` and reports no counts, so an older deploy
 * shows a plain list rather than "0" against every address.
 */
export const describeReceivedAt = (option: ReceivedAtOption): string | undefined => {
  if (option.conversations <= 0) return undefined;
  // NOT the word "delivered": the filter is now LABELLED "Delivered to", and a row
  // without the mark would then read as a bug rather than as a weaker signal. What
  // separates these two is who says so — our own receiving server, or the sender.
  return option.deliveredConversations > 0
    ? `${option.conversations} · confirmed`
    : `${option.conversations}`;
};

/**
 * The list could not be read — NOT "this workspace receives on nothing". A backend that bounds
 * the read answers 503 `{ timedOut: true }` when it runs out of time (never cached there), and the
 * filter must say so with a retry rather than vanish. An older backend never sends 503; its other
 * failures land here too and get the same retry.
 */
export class ReceivedAtOptionsError extends Error {
  constructor(readonly timedOut: boolean) {
    super(timedOut ? 'The received-at list took too long to read' : 'The received-at list failed');
    this.name = 'ReceivedAtOptionsError';
  }
}

/** 401/403/404: the route is absent (an older backend) or not ours to read — no filter, no error. */
const NOT_OFFERED = new Set([401, 403, 404]);

/** Turns a failed read into "not offered" (null) or the error the filter shows. */
export const receivedAtFailure = (error: unknown): ReceivedAtOptionsError | null => {
  // The api-client rejects with `status` and the response body as `data` (errorShape).
  const failed = error as
    | { status?: unknown; data?: { timedOut?: unknown } | null }
    | null
    | undefined;
  const status = Number(failed?.status);
  if (NOT_OFFERED.has(status)) return null;
  const body = failed?.data;
  return new ReceivedAtOptionsError(status === 503 && body?.timedOut === true);
};
