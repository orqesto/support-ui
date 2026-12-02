import { formatAge, formatDate, formatWhen } from '@/lib/utils';

/**
 * The first line of a list card and a kanban card: team chip · (suspicion) · sender · age, which
 * must stay ONE line inside the card at any width, with nothing drawn past the edge and no chip
 * reduced to a bare "…" (owner rule, 2026-12).
 *
 * Who gives way, in order: the date before the age, then the chips' text (down to their icons),
 * then the sender's name (down to a few letters), then the chips themselves (hidden). The age
 * never does.
 *
 * HEADER_LEAD is a one-line box that wraps RIGHT TO LEFT (`flex-row-reverse`), laid out from the
 * sender back towards the team chip. The DOM keeps the reading order (team chip, suspicion mark,
 * sender — what a screen reader reads and a copy copies); the `order` classes below give the
 * layout order (sender 1, suspicion 2, team 3), which line breaking follows. When the box
 * cannot hold the sender's least width plus a chip's icon, that chip wraps onto the hidden
 * second line — the team chip before the suspicion mark. Of the room left over the sender takes
 * all it can use first (grow 1000), then the chips (grow 1), each up to its own full width.
 */
export const HEADER_LEAD =
  'flex flex-row-reverse flex-wrap justify-end content-start items-center h-5 overflow-hidden min-w-0 basis-0 grow-[1000] max-w-max';

/** The sender group in a HEADER_LEAD: its basis is the least of it worth keeping on the line. */
export const HEADER_SENDER = 'order-1 flex items-center min-w-0 basis-[88px] grow-[1000] max-w-max';

/**
 * A chip in a HEADER_LEAD: placed at its icon's width (add `min-w-[…]`), widens with room. Add
 * HEADER_SUSPICION or HEADER_TEAM for its place in the layout order.
 */
export const HEADER_CHIP = 'flex basis-0 grow max-w-max';
export const HEADER_SUSPICION = 'order-2';
export const HEADER_TEAM = 'order-3';

/**
 * The age at the end of the line, right-aligned. With `withDate` the date before it ("02 Dec,
 * 19:10 · ") shows when there is room and wraps out of sight when there is not — the age itself
 * always stays. The full date is in the title.
 *
 * Laid out right to left, the age comes first in the DOM. So with a date the visible parts are
 * aria-hidden and not selectable, and a screen-reader-only text reads (and copies as) "02 Dec,
 * 19:10, 5m"; the age alone is just shown.
 */
export const HeaderWhen = ({ at, withDate = false }: { at: string | Date; withDate?: boolean }) => {
  const age = formatAge(at);
  const full = withDate ? formatWhen(at) : age;
  // formatWhen is "<date> · <age>"; anything else (an unreadable date: "—") shows as it is.
  const date = full !== age && full.endsWith(age) ? full.slice(0, full.length - age.length) : '';
  const shown = full.endsWith(age) ? age : full;
  const spoken = date ? `${date.replace(/\s*·\s*$/, '')}, ${age}` : shown;
  return (
    <span
      className="flex flex-row-reverse flex-wrap content-start h-4 overflow-hidden ml-auto basis-[4ch] min-w-[4ch] grow max-w-max font-mono leading-4 whitespace-nowrap text-[11px] text-muted-foreground"
      title={formatDate(at)}
    >
      {date ? (
        <>
          <span aria-hidden="true" className="select-none">
            {shown}
          </span>
          <span aria-hidden="true" className="select-none">
            {date.replace(/ $/, '\u00a0')}
          </span>
          <span className="sr-only">{spoken}</span>
        </>
      ) : (
        // The age alone reads in order: no stand-in text needed.
        <span>{shown}</span>
      )}
    </span>
  );
};
