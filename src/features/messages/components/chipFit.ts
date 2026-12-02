/**
 * Chips that shrink without ever drawing outside their own box, and that show something
 * meaningful or nothing at all — never a bare "…" or a one-letter stub (owner rule, 2026-12).
 *
 * The trick is flex WRAPPING inside a box one line tall with `overflow: hidden`: a part that
 * cannot get its minimum width moves onto the box's second line, which is never shown. Line
 * breaking decides by each part's flex basis (clamped by its min/max width), so a part's basis is
 * the least of it worth showing, and `grow` + `max-w-max` let it widen back to its full text.
 *
 * Each box opens with an empty `before:` item, zero wide and as tall as the box. It holds the
 * first line, so that (a) even the first real part can wrap away — a lone first item never wraps,
 * it would stay and be clipped mid-word — and (b) the first line is always the box's full height,
 * so a wrapped part starts below the box and not half inside it.
 *
 * In order, a pill with an icon gives up: the detail (shortened, then gone), the label (shortened
 * to a few letters, then gone), and finally — when even its icon does not fit — the whole pill.
 * The tooltip (or title) always carries the full text.
 */

/**
 * The flex item a chip sits in (often the Tooltip's own wrapper): one 20px line, never wider
 * than its row. The pill inside wraps onto the hidden second line when the box is narrower than
 * the pill's minimum, so the box may shrink to nothing without anything showing outside it.
 */
export const FIT_BOX =
  "inline-flex flex-wrap content-start h-5 min-w-0 max-w-full overflow-hidden before:content-[''] before:w-0 before:h-full";

/**
 * A text-only pill: all of its text when it fits; shortened with "…" down to about five
 * letters; below that it wraps away (hidden) rather than become a stub. Add the colours.
 */
export const TEXT_PILL =
  'h-5 leading-5 px-1.5 rounded text-[11px] font-semibold whitespace-nowrap truncate basis-[5em] grow max-w-max';

/**
 * A pill led by an icon (add the padding, height, colours and a `min-w-[…]` of padding + icon
 * width): its text parts wrap away one by one, the icon stays as long as the pill shows.
 */
export const ICON_PILL =
  "flex flex-wrap content-start items-center justify-center gap-x-1 overflow-hidden max-w-full whitespace-nowrap before:content-[''] before:w-0 before:h-full before:-mr-1";

/**
 * The container of a pill built from segments (see AlertPill): transparent, no padding or gap —
 * each part carries the colour itself, so the visible pill is exactly as wide as the parts that
 * show (an ICON_PILL's colour fills the whole box even when only its icon is left).
 */
export const SEGMENT_PILL =
  "flex flex-wrap content-start items-center justify-start overflow-hidden max-w-full whitespace-nowrap before:content-[''] before:w-0 before:h-full";

/** A text part in an ICON_PILL: shortened to about four letters, then wraps away. */
export const PILL_TEXT = 'truncate basis-[3.5em] max-w-max';
