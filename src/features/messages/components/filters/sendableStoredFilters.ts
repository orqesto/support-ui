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
 * ⛔ The enum lists are checked against the backend's contract (`ThreadFilterValues` in
 * src/types/generated/api.ts, from support-service `src/contracts/entities/threadFilterValues.ts`,
 * which its parser reads; `processed` for threadStatus,
 * `parseIdParam` for a label id). They are the values the backend ACCEPTS, not the ones the menus
 * offer: an older view may hold a value no menu offers any more, which the backend still takes.
 */
import type { components } from '@/types/generated/api';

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
type Published = components['schemas']['ThreadFilterValues'];

/**
 * A published list, written out once: a value the backend does not publish fails to compile, and
 * so does one it publishes that is missing here (after `npm run gen:types`).
 */
const listOf =
  <K extends keyof Published>() =>
  <const L extends readonly Published[K][]>(
    list: L & ([Exclude<Published[K], L[number]>] extends [never] ? unknown : 'missing a value')
  ): readonly string[] =>
    list;

/** The values the backend accepts, checked against its contract (`ThreadFilterValues`). */
const PUBLISHED = {
  lifecycle: listOf<'lifecycle'>()([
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
  queue: listOf<'queue'>()([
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
  read: listOf<'read'>()(['all', 'read', 'unread']),
  processed: listOf<'processed'>()([
    'all',
    'open',
    'in_progress',
    'pending',
    'closed',
    'processed',
    'unprocessed',
  ]),
  linkedTicketStatus: listOf<'linkedTicketStatus'>()([
    'pending',
    'open',
    'in_progress',
    'resolved',
    'closed',
  ]),
  ageRange: listOf<'ageRange'>()(['lt24h', '1to7d', '1to4w', 'gt1mo']),
  priority: listOf<'priority'>()(['low', 'medium', 'high', 'critical']),
};

const ACCEPTS: Readonly<Record<string, (text: string) => boolean>> = {
  lifecycle: oneOf(PUBLISHED.lifecycle),
  queue: oneOf(PUBLISHED.queue),
  read: oneOf(PUBLISHED.read),
  // Sent as `processed`.
  threadStatus: oneOf(PUBLISHED.processed),
  linkedTicketStatus: oneOf(PUBLISHED.linkedTicketStatus),
  ageRange: oneOf(PUBLISHED.ageRange),
  priority: csvOf(oneOf(PUBLISHED.priority)),
  labelId: csvOf(labelId),
  receivedFrom: date,
  receivedTo: date,
};

/** The keys sent even when they hold `'all'` (no `!== 'all'` before sending). */
const SENT_EVEN_AS_ALL: readonly string[] = ['receivedFrom', 'receivedTo'];

const refused = (key: string, value: unknown): boolean => {
  const accept = ACCEPTS[key];
  // Not sent as stored, or not sent at all (absent, empty: the request leaves it out).
  // A stored `false` IS sent (`false !== 'all'`, threadApiFilters) and refused: checked below.
  if (!accept || value === undefined || value === null || value === '') {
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
