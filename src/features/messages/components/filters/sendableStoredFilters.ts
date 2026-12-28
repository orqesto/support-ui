/**
 * A saved view's filters without the values the backend would refuse, as this app sends them.
 *
 * The backend's thread filters fail closed: a value it cannot honour lists NOTHING (it used to be
 * ignored). A view saved by an older version of this app may hold such a value. The views the
 * server hands over are already cleaned there, by the same rules (support-service
 * `storedViewFilters.ts`). This copy is for the views applied WITHOUT the server: this browser's
 * own copy, when the saved-views endpoint does not answer, or when carrying it across failed.
 * The value is turned OFF (`'all'`, or `''` for the two dates, which this app then does not
 * send), never deleted: the value used to be ignored, so "off" is its old reading. A deleted key
 * would not turn the filter off, because applying a view MERGES into the current filters
 * (MessageFilterBar `applyView`): the current value would stay on.
 *
 * Only the keys this app sends as stored are checked (threadApiFilters.ts,
 * kanbanSharedFilters.ts); `'all'` is not sent there, so it is kept, and it still resets the
 * filter when the view is applied. Flags are sent as `'true'`, and `negate` and `madeBy` are
 * reduced to valid values before sending, so those are never refused.
 *
 * ⛔ The value lists mirror the backend's (support-service
 * `src/modules/inbox/controllers/helpers/filterQueryValues.ts`; `processed` for threadStatus,
 * `parseIdParam` for a label id). They are the values the backend ACCEPTS, not the ones the menus
 * offer: an older view may hold a value no menu offers any more, which the backend still takes.
 */
const MAX_INT4 = 2147483647;

const oneOf =
  (values: readonly string[]) =>
  (text: string): boolean =>
    values.includes(text);

/** A CSV whose every entry is accepted; no entry at all (`,`) is refused, as by the backend. */
const csvOf =
  (accept: (entry: string) => boolean) =>
  (text: string): boolean => {
    const entries = text
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean);
    return entries.length > 0 && entries.every(accept);
  };

const labelId = (entry: string): boolean => /^\d+$/.test(entry) && Number(entry) <= MAX_INT4;
const date = (text: string): boolean => !Number.isNaN(new Date(text).getTime());

/** Each key this app sends as stored, and the values the backend accepts for it. */
const ACCEPTS: Readonly<Record<string, (text: string) => boolean>> = {
  lifecycle: oneOf([
    'all',
    'open',
    'unreviewed',
    'in_progress',
    'awaiting',
    'replied',
    'pending',
    'resolved',
    'closed',
    'needs_us',
  ]),
  queue: oneOf([
    'all',
    'not_analysed',
    'archived',
    'suspicious',
    'spam',
    'spam_unconfirmed',
    'spam_confirmed',
    'needs_routing',
    'outbound_echo',
    'no_lane',
  ]),
  read: oneOf(['all', 'read', 'unread']),
  // Sent as `processed`.
  threadStatus: oneOf([
    'all',
    'open',
    'in_progress',
    'pending',
    'closed',
    'processed',
    'unprocessed',
  ]),
  linkedTicketStatus: oneOf(['pending', 'open', 'in_progress', 'resolved', 'closed']),
  ageRange: oneOf(['lt24h', '1to7d', '1to4w', 'gt1mo']),
  priority: csvOf(oneOf(['low', 'medium', 'high', 'critical'])),
  labelId: csvOf(labelId),
  receivedFrom: date,
  receivedTo: date,
};

/** The keys sent even when they hold `'all'` (no `!== 'all'` before sending). */
const SENT_EVEN_AS_ALL: readonly string[] = ['receivedFrom', 'receivedTo'];

const refused = (key: string, value: unknown): boolean => {
  const accept = ACCEPTS[key];
  // Not sent as stored, or not sent at all (absent, empty: the request leaves it out).
  if (!accept || value === undefined || value === null || value === '' || value === false) {
    return false;
  }
  if (value === 'all' && !SENT_EVEN_AS_ALL.includes(key)) return false;
  if (typeof value === 'number' || typeof value === 'boolean') return !accept(String(value));
  // Text is checked; anything else (an object, an array) is never a valid filter value.
  return typeof value === 'string' ? !accept(value) : true;
};

/** This app's "off" value for a key: `'all'`, or `''` (not sent) for the dates. */
const offValue = (key: string): string => (SENT_EVEN_AS_ALL.includes(key) ? '' : 'all');

/** The stored filters with each refused value turned off; the input itself when none is. */
export const sendableStoredFilters = <T extends Record<string, unknown>>(stored: T): T => {
  let out: Record<string, unknown> | undefined;
  for (const [key, value] of Object.entries(stored)) {
    if (!refused(key, value)) continue;
    out ??= { ...stored };
    out[key] = offValue(key);
  }
  return (out as T | undefined) ?? stored;
};
