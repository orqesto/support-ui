/**
 * What a KB entry's personal-data state means and what to do about it, in words — one source for
 * the status badge (its tooltip title and the screen-reader text inside it) and the visible note
 * in the entry drawer, so keyboard, touch and screen-reader users read the same as a mouse hover.
 */
import { isUnreadableOnly, personalDataReasonText } from './personalDataKinds';
import { formatDate } from '@/lib/utils';
import type { KBEntry } from '@/features/kb/services/kb.service';

/** When the next try is: its time, or — when that time has passed — "at the next check". */
const nextTry = (retryAt: string | null, now: number): string => {
  if (!retryAt) return '';
  const at = Date.parse(retryAt);
  if (Number.isNaN(at)) return '';
  return at <= now ? ' Next try: at the next check.' : ` Next try: ${formatDate(retryAt)}.`;
};

/**
 * Held for personal data: why, and the real steps to bring it back (a hidden entry has Unhide).
 * Held only because the text could not be read for the check: nothing found to edit out — Unhide
 * checks it again (BE kbEntryState), and a text it still cannot read is refused with "shorten or
 * simplify it". Any real kind beside "unreadable" keeps "edit that out".
 */
export const heldForPersonalDataNote = (personalData: {
  kinds: string[];
  checkedAt: string;
}): string =>
  `Not used in answers: ${personalDataReasonText(personalData.kinds)} (checked on ${formatDate(personalData.checkedAt)}). ` +
  (isUnreadableOnly(personalData.kinds)
    ? 'Unhide checks it again; if it still cannot be read, shorten or simplify the text first.'
    : 'To use it again, edit that out, then Unhide it.') +
  ' An entry that was not live before it was held then needs Approve too.';

/**
 * The personal-data check could not run yet. Neutral on the cause: the AI did not answer, its
 * answer could not be read, or the run's time ran out — the API does not send which.
 */
export const couldNotCheckNote = (
  held: boolean,
  retryAt: string | null,
  now: number = Date.now()
): string =>
  `The personal-data check could not run yet.${
    held
      ? ' It is out of answers until a retry checks it, and comes back by itself if nothing is found.'
      : ' It is retried automatically.'
  }${nextTry(retryAt, now)}`;

/** Saved while no AI was set up: in use, not checked for personal data yet. */
export const NOT_YET_CHECKED_NOTE =
  'Saved while no AI was set up, so it has not been checked for personal data yet. It is checked automatically once AI is set up.';

/** The note for an entry's personal-data state, or null when there is none to explain. */
export const personalDataNoteOf = (
  entry: Pick<KBEntry, 'hidden' | 'personalData' | 'personalDataWaiting' | 'personalDataUnchecked'>
): string | null => {
  if (entry.personalData && entry.hidden) return heldForPersonalDataNote(entry.personalData);
  const unchecked = entry.personalDataUnchecked ?? null;
  if (unchecked) return couldNotCheckNote(unchecked.held && entry.hidden, unchecked.retryAt);
  if (entry.personalDataWaiting) return NOT_YET_CHECKED_NOTE;
  return null;
};
