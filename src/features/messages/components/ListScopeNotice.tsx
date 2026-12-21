/**
 * The sentence the inbox never said.
 *
 * The list has always answered a narrowed question without mentioning it narrowed
 * anything. On one real workspace it renders `1–50 of 5` against 3,014 conversations —
 * 2,935 resolved, 2,952 mined from the knowledge base — with nothing on screen saying
 * so. Worse in the empty state: "No messages found" while three thousand sit one filter
 * away.
 *
 * ⛔ `scope === null` means NO INFORMATION (not asked, or the count failed) and renders
 * NOTHING. It is not `hidden: 0`, which means the list genuinely is everything. Showing
 * "0 hidden" for an unknown would be a confident false reassurance — the exact failure
 * this component exists to remove.
 *
 * ⚠️ The reasons OVERLAP and are never summed. A resolved thread mined from the KB is
 * counted under both; on that workspace the two are 2,935 and 2,952 against 3,009 hidden.
 *
 * ⛔ AND EACH CHIP IS THE SIZE OF ITS WHOLE BUCKET, not its overlap with `hidden`. The
 * backend does that deliberately so a chip's number equals the list the click opens
 * (`lensScope.ts`); intersecting would make the chip say 8 and the destination show 27.
 *
 * 🪤 Which is why the WORDING here has to keep them apart. This rendered
 * "19 hidden by the current view · 27 waiting on a reply · 11 awaiting routing" — one
 * sentence, one separator, so the chips read as a breakdown of the 19 and the whole line
 * read as broken arithmetic. It was reported as a bug, and a reader went and "fixed" the
 * SQL before an integration test stopped them. The counts were right; the sentence was
 * claiming something they never said. They are now labelled as somewhere to GO.
 */
import { HIDDEN_BUCKET_LABELS } from '@/lib/threadStateLabels';
import { ChevronDown, EyeOff } from 'lucide-react';
import { useCallback, useId, useRef, useState } from 'react';
import { useClickOutside } from '@/features/messages/hooks/useClickOutside';
import { formatTotal } from '@/lib/listTotals';
import type { ListScope } from '@/services/message.service';
import type { FilterState } from '@/features/messages/stores/messagesStore';

type Props = {
  scope: ListScope | null;
  /** `pagination.total` — how many the current lens matched. */
  shown: number;
  /** `shown` is a lower bound (`pagination.totalCapped`): rendered `10,000+`. */
  shownCapped?: boolean;
  /**
   * Applies the lens that shows a hidden category.
   *
   * `needsListView` marks a category the KANBAN cannot display at all — the caller has to
   * leave the board as well as change the filter, or the click would set a filter and
   * appear to do nothing. Only `outbound_echo` is in that position today.
   */
  onJump: (filters: Partial<FilterState>, needsListView?: boolean) => void;
  /**
   * Wording for where the rows are hidden from. The board hides more than the list does.
   * `caption` is the list's wording drawn as part of the list caption bar (Messages list v2):
   * no card of its own, it fills the space between Select page and the list settings.
   */
  surface?: 'list' | 'board' | 'caption';
  /**
   * Whether any lens is actually set — i.e. whether "clear the view" would CHANGE anything.
   *
   * ⛔ Load-bearing, and measured. The residue row clears the lens, which widens a lensed
   * list of 45 to 223 on the client workspace this was reported from. But when no lens is
   * set, the very same click is a no-op: those rows are outside the DEFAULT browse lens,
   * which clearing cannot undo. Offering the action anyway would replace the owner's
   * complaint ("not clickable") with a strictly worse one — a button that visibly does
   * nothing, the defect `kanbanSharedFilters.ts` carries its own warning about.
   *
   * Absent means "unknown", and the row falls back to the count-only rendering it had.
   */
  lensActive?: boolean;
  /**
   * UNREAD arrivals per hidden queue — the same `suspicious_arrival` / `spam_arrival` counts
   * the board badges its Suspicious and Spam column headers with. The list hides both queues
   * by default, so without this a new suspicious message was invisible from the list: the
   * menu showed the queue's TOTAL (33) with nothing saying any of it was new. Absent or 0
   * renders nothing, exactly as before.
   */
  arrivals?: Partial<Record<ArrivalQueue, number>>;
  /** Called after a row with unread arrivals is opened — opening the queue IS reviewing it. */
  onReviewArrivals?: (queue: ArrivalQueue) => void;
};

export type ArrivalQueue = 'suspicious' | 'spam';
const isArrivalQueue = (key: string): key is ArrivalQueue => key === 'suspicious' || key === 'spam';

/** Same look as the board's column badge (MessagesKanbanView), so one signal reads the same. */
const NEW_BADGE_CLASS =
  'shrink-0 inline-flex items-center justify-center min-w-[1.25rem] h-5 px-1.5 text-[10px] font-bold rounded-full bg-primary text-primary-foreground';
const formatNew = (count: number) => `${count > 99 ? '99+' : count} new`;

/**
 * Each chip jumps to the lens that actually holds those rows, mirroring the backend
 * bucket. `other` has no single lens — a lens can pin on things that are not a
 * classification (the Active view also pins "no reply yet") — so it is reported as
 * plain text rather than given a button that would land somewhere wrong.
 */
const REASONS: Array<{
  key: keyof ListScope['hiddenBecause'];
  label: string;
  filters?: Partial<FilterState>;
  /** The board has no column for these — jumping must also leave the board. */
  needsListView?: boolean;
}> = [
  {
    key: 'terminal',
    label: HIDDEN_BUCKET_LABELS.terminal,
    filters: { lifecycle: 'resolved', queue: 'all' },
  },
  {
    // Was a count with nothing to click, on the grounds that the bucket had no single
    // lens. It has one: the API's `showKBOnly` adds `isFromKBSource = 'true'` and
    // partitions the list exactly (29 KB + 21 not-KB = 50 on a staging workspace).
    // ⚠️ `lifecycle: 'all'` + `queue: 'all'` are not decoration. The jump MERGES onto
    // whatever lens is already set, and the menu's own footnote promises each figure is
    // "the size of its whole bucket" — so a stale lens would make the landing contradict
    // the number just clicked. Measured on staging org 21: showKBOnly alone 29, with a
    // stale lifecycle=awaiting 12, with a stale queue=spam **0** — an empty list.
    key: 'knowledgeBase',
    label: HIDDEN_BUCKET_LABELS.knowledgeBase,
    filters: { showKBOnly: true, lifecycle: 'all', queue: 'all' },
    /**
     * ⛔ NOT `needsListView` — but NOT for the reason written here until 2026-09-14, which
     * was false and cost a client a visible defect. It said "the board's predicate applies
     * no KB exclusion at all — these rows ARE on the board". Four of the nine lanes
     * (`notAnalysed`, `archived`, `spam`, `suspicious`) each carry `notKb`, so a KB row
     * that never reached a terminal status was refused by every one of them. Measured on
     * TraumaTeam: of 1,322 KB rows, 1,211 had a lane and 111 had none — and because this
     * bucket is suppressed on the board, those 111 were counted by `hidden` (114) and named
     * by nothing. The menu read "Not shown 114" over a single visible entry of 3.
     *
     * The flag is still wrong here, because the bucket is not the unit: 1,211 of these rows
     * ARE on the board and citing all 1,322 as not-shown would be the opposite lie. The
     * lane-less ones are reached by the board's tenth column instead (`queue=no_lane`),
     * which is a complement and so cannot go stale the way this comment did.
     */
  },
  {
    key: 'awaitingOrReplied',
    label: HIDDEN_BUCKET_LABELS.awaitingOrReplied,
    filters: { lifecycle: 'awaiting', queue: 'all' },
  },
  {
    key: 'needsRouting',
    label: HIDDEN_BUCKET_LABELS.needsRouting,
    filters: { queue: 'needs_routing', lifecycle: 'all' },
  },
  { key: 'spam', label: HIDDEN_BUCKET_LABELS.spam, filters: { queue: 'spam', lifecycle: 'all' } },
  { key: 'suspicious', label: HIDDEN_BUCKET_LABELS.suspicious, filters: { queue: 'suspicious', lifecycle: 'all' } },
  {
    key: 'notAnalysed',
    label: HIDDEN_BUCKET_LABELS.notAnalysed,
    filters: { queue: 'not_analysed', lifecycle: 'all' },
  },
  { key: 'archived', label: HIDDEN_BUCKET_LABELS.archived, filters: { queue: 'archived', lifecycle: 'all' } },
  {
    // Was the largest identifiable share of `other`, where it rendered as a number with
    // nothing to click. It now has both a name and the only lens that reaches it.
    key: 'orphanOutgoing',
    label: HIDDEN_BUCKET_LABELS.orphanOutgoing,
    filters: { queue: 'outbound_echo', lifecycle: 'all' },
    needsListView: true,
  },
  {
    /**
     * The residue no bucket claims — and, since 2026-09-14, still somewhere to GO.
     *
     * It had no action on the grounds that it has no precise lens, which is true and was
     * not an answer: the entry sits under a heading that reads "Show instead — applies a
     * filter", so a dead number there is the complaint the whole component exists to fix,
     * twice over. The owner rejected "it is correct because it is a residue" explicitly.
     *
     * Clearing the lens entirely is the honest destination. It is the one filter guaranteed
     * to CONTAIN these rows — a superset rather than an exact match — so the label says
     * `clear the view` rather than naming a count the landing would contradict.
     */
    key: 'other',
    label: HIDDEN_BUCKET_LABELS.other,
    /**
     * ⚠️ Clears every lens that can narrow this list — `showKBOnly` and `status` included.
     *
     * `status` is not decoration: `useMessagesData` maps `status: 'all'` to the widening the
     * backend sanctions (`view=active&processed=all`), and SKIPS it entirely while a
     * lifecycle or queue is set. So clearing the pair is what actually widens — measured on
     * TraumaTeam 2026-09-14, a lensed list of 45 becomes 223. Leaving `status` behind would
     * clear the lens and keep the narrower `view`, which reads as the click doing nothing.
     */
    filters: {
      lifecycle: 'all',
      queue: 'all',
      columnId: 'all',
      showKBOnly: false,
      status: 'all',
    },
  },
];

/**
 * Where a "Not shown" bucket's rows live: the lens its chip applies, and whether it needs the list
 * (the board has no column for it). Shared with the searched list's "Also found in other views"
 * section (OutsideViewMatches), so a group there jumps exactly where this menu does.
 */
export const scopeReasonJump = (
  key: keyof ListScope['hiddenBecause']
): { filters: Partial<FilterState>; needsListView?: boolean } | null => {
  const reason = REASONS.find((entry) => entry.key === key);
  return reason?.filters ? { filters: reason.filters, needsListView: reason.needsListView } : null;
};

export const ListScopeNotice = ({
  scope,
  shown,
  shownCapped = false,
  onJump,
  surface = 'list',
  lensActive,
  arrivals,
  onReviewArrivals,
}: Props) => {
  /**
   * The destinations live behind one trigger. On the board only the buckets with no lane
   * survive the filter (one or two), but the list shows every bucket and seven is a real
   * workspace: as one sentence they wrapped to three lines, pushed the list down, and read as
   * broken arithmetic. Behind a trigger the row is one line however many buckets a workspace
   * has, and the counts sit right-aligned where they can be compared.
   *
   * Hooks stay above the early return: React counts them per render.
   */
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const close = useCallback(() => setOpen(false), []);
  useClickOutside(rootRef, open, close);

  // No information, or nothing hidden. In both cases the honest thing is silence:
  // the pagination line already states the count, and inventing a reassurance here
  // would be the same species of claim the component was written to stop.
  if (!scope || scope.hidden <= 0) return null;
  /**
   * A searching scope counted to its cap (`capped`): every number is "at least", shown `N+`
   * (owner 2026-11-05 — a common word's scope stops at 200, and silence there hid every match
   * outside the view). No "X of Y" is built from it: a walked list counts further than its scope
   * (1,000+ against 200+), so the phrase could read "1,000+ of 200+". The board's sentence is
   * arithmetic on the two (lane for X of Y, Z have none) — it stays silent when capped.
   */
  const capped = scope.capped === true;
  if (capped && surface === 'board') return null;
  const atLeast = (count: number) => formatTotal(count, capped);

  const isBoard = surface === 'board';
  const isCaption = surface === 'caption';

  // ⛔ `?? 0` would be wrong here: a bucket the backend does not send yet is UNKNOWN, and
  // the filter below drops it either way. Coalescing first and asserting later is how a
  // "0 outbound echoes" would eventually get rendered as a fact. Absent stays absent.
  const present = REASONS.map((reason) => ({
    ...reason,
    count: scope.hiddenBecause[reason.key],
  }))
    .filter((reason): reason is typeof reason & { count: number } => (reason.count ?? 0) > 0)
    /**
     * ⛔ ON THE BOARD, MOST OF THESE ARE NOT REASONS — THEY ARE LANES.
     *
     * `boardLanePredicate` ORs nine columns INCLUDING resolved, and applies no KB
     * exclusion at all, so terminal / suspicious / notAnalysed / archived / spam /
     * awaitingOrReplied rows are all ON the board, and `needs_routing` rides along as a
     * mark rather than being excluded. Listing them under "not shown on this board"
     * told the agent the board was hiding the very rows it was displaying.
     *
     * Observed on staging org 21: "Showing 2,880 of 2,910 — 30 not shown on this board ·
     * 2,864 resolved or closed · 2,904 from the knowledge base". The 2,864 are counted
     * INSIDE the 2,880 and cited as a reason for exclusion in the same sentence.
     *
     * 🔑 The board's own `needsListView` flag already encodes "this bucket has no column
     * here", so it is the filter — not a second list to keep in sync with the first.
     * `other` survives because it is BY DEFINITION the rows no lane claims, and on the
     * board it is the only honest entry: it is what `hidden` counts.
     */
    // ⛔ `??` is not interchangeable here and the lint rule's suggestion would be a bug:
    // `needsListView` is `boolean | undefined`, and `false ?? x` yields false where
    // `false || x` falls through to x. Compared explicitly so the operand is a boolean.
    .filter((reason) => !isBoard || reason.needsListView === true || reason.key === 'other');

  /**
   * Two different claims, so two different places. `other` is a SUBSET of `hidden` — the
   * rows no bucket claims — and is the menu's footnote row with nothing to click. The rest
   * are lens totals: each is the size of the list its row opens, so a number larger than
   * `hidden` is exactly what a reader should expect, and the menu labels them as filters.
   * The trigger's count is the destinations only; the subset is not somewhere to go.
   */
  const subsets = present
    .filter((reason) => reason.key === 'other')
    // See `lensActive`: with nothing to clear, the row keeps its count and loses its button.
    .map((reason) => (lensActive ? reason : { ...reason, filters: undefined }));
  const destinations = present.filter((reason) => reason.key !== 'other');
  const newFor = (queue: ArrivalQueue) => Math.max(0, arrivals?.[queue] ?? 0);
  // Only queues this menu actually offers: a badge on the trigger with no row to open would
  // be a signal with nowhere to go.
  const newTotal = destinations.reduce(
    (sum, reason) => sum + (isArrivalQueue(reason.key) ? newFor(reason.key) : 0),
    0
  );
  const hasMenu = destinations.length > 0 || subsets.length > 0;

  return (
    <div
      ref={rootRef}
      className={
        isBoard
          ? // On the board this is a caption on the Board/Triage row, not a card of its own:
            // the row it used to occupy (52px with its gap) came straight out of the lanes,
            // on the one screen where lane height IS the working area. One line, always:
            // the sentence truncates before anything else on that row yields.
            'flex items-center gap-x-1.5 min-w-0 text-xs text-muted-foreground'
          : isCaption
            ? // In the list caption bar: the caption is the chrome, this is its middle.
              'flex flex-1 items-center gap-x-2 min-w-0 text-[12.5px] text-muted-foreground'
            : 'flex items-center gap-x-2 min-w-0 px-3 py-2 mb-3 text-sm rounded-md border bg-muted/40 text-muted-foreground'
      }
      data-testid="list-scope-notice"
    >
      {!isCaption && (
        <EyeOff
          className={isBoard ? 'w-3.5 h-3.5 shrink-0' : 'w-4 h-4 shrink-0'}
          aria-hidden="true"
        />
      )}
      {/**
       * ⛔ The board does NOT say "Showing N". `shown` there is the board query's total
       * across all nine lanes, while the screen renders only the columns the agent has
       * toggled on — 2,880 claimed against 14 cards actually visible on staging org 21.
       * Neither number is wrong; "Showing" was. The board's honest claim is about
       * COVERAGE — which rows it has a lane for — and that holds whatever is collapsed.
       *
       * The sentence is VERBATIM what it was before the destinations moved behind the
       * trigger. Do not compress it: "1,356 hidden · 1 by this view" makes the subset read
       * as a second, contradictory total — the exact bug the wording exists to prevent.
       */}
      {isBoard ? (
        <span className="truncate min-w-0">
          This board has a lane for{' '}
          <strong className="font-mono text-foreground">
            {(scope.withoutLens - scope.hidden).toLocaleString()}
          </strong>{' '}
          of{' '}
          <strong className="font-mono text-foreground">
            {scope.withoutLens.toLocaleString()}
          </strong>{' '}
          — {scope.hidden.toLocaleString()} have none
        </span>
      ) : isCaption ? (
        /**
         * The list caption (Messages list v4): "24 of 550". The hidden count is the "Not shown"
         * chip beside it — its own control, never part of this phrase — so the misreading the
         * long sentence guards against (chips read as a breakdown of it) cannot happen here.
         * The full sentence stays for screen readers.
         */
        <span className="truncate min-w-0">
          <strong className="font-mono text-foreground">{formatTotal(shown, shownCapped)}</strong>{' '}
          {capped ? (
            'shown'
          ) : (
            <>
              of{' '}
              <strong className="font-mono text-foreground">
                {scope.withoutLens.toLocaleString()}
              </strong>
            </>
          )}
          <span className="sr-only">
            {' '}
            — {atLeast(scope.hidden)} hidden by the current view
          </span>
        </span>
      ) : (
        <span className="truncate min-w-0">
          Showing{' '}
          <strong className="font-mono text-foreground">{formatTotal(shown, shownCapped)}</strong>{' '}
          {!capped && (
            <>
              of{' '}
              <strong className="font-mono text-foreground">
                {scope.withoutLens.toLocaleString()}
              </strong>{' '}
            </>
          )}
          — {atLeast(scope.hidden)} hidden by the current view
        </span>
      )}
      {hasMenu && (
        <div className={isBoard ? 'relative shrink-0' : 'relative shrink-0 ml-auto'}>
          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={open}
            aria-controls={menuId}
            onClick={() => setOpen((prev) => !prev)}
            className="font-display inline-flex items-center gap-1 h-6 px-2 rounded-md border border-border text-[12px] text-muted-foreground hover:text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Not shown
            {/*
              The count of ITEMS hidden, not of categories.
              ⛔ This used to render `destinations.length` — how many kinds of not-shown the
              menu lists. "Not shown 7" therefore meant "seven categories", while every
              reader took it for seven conversations. The honest number was already on
              screen in the sentence beside this button, but that sentence is `truncate` in
              a flexed header, so it is the first thing to disappear when space is tight —
              leaving the misleading badge as the only number visible. Reported exactly that
              way from the board.
            */}
            <b className="font-mono font-semibold text-foreground">{atLeast(scope.hidden)}</b>
            {newTotal > 0 && (
              <span className={NEW_BADGE_CLASS} aria-label={`${newTotal} new in hidden queues`}>
                {formatNew(newTotal)}
              </span>
            )}
            <ChevronDown className="w-3 h-3" aria-hidden="true" />
          </button>
          {open && (
            <div
              id={menuId}
              role="menu"
              aria-label="Not shown"
              /*
                ⛔ Anchor the panel to the SAME EDGE the trigger is anchored to.
                `left-0` alone pins the panel's left edge to the trigger's left and lets
                290px grow rightwards — but on the list the trigger is pushed to the far
                right by `ml-auto`, so there is nothing to grow into. Measured on a live
                2560px viewport: trigger right 2504, panel right 2663 — 103px off-screen,
                and worse the narrower the window. The board does not right-align its
                trigger, so there `left-0` is still the correct side.
              */
              className={`absolute ${isBoard ? 'left-0' : 'right-0'} top-full mt-1.5 z-30 w-[290px] rounded-lg border border-border bg-card p-[5px] shadow-xl text-foreground`}
            >
              {/**
               * These rows are FILTER PRESETS, not navigation. Each carries `filters` and
               * calls `onJump`; the applied lens then shows in the token bar as a removable
               * token, so what changed and how to undo it are both visible. As underlined
               * words in a sentence they read as links to somewhere else.
               */}
              {destinations.length > 0 && (
                <div className="font-display px-2 pt-1.5 pb-1 text-[10.5px] font-semibold uppercase tracking-[0.09em] text-muted-foreground/80">
                  Show instead — applies a filter
                </div>
              )}
              {destinations.map((reason) =>
                reason.filters ? (
                  <button
                    key={reason.key}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpen(false);
                      onJump(reason.filters as Partial<FilterState>, reason.needsListView);
                      if (isArrivalQueue(reason.key) && newFor(reason.key) > 0) {
                        onReviewArrivals?.(reason.key);
                      }
                    }}
                    className="flex items-center gap-2 w-full px-2 py-1.5 rounded-[5px] text-[13px] text-left hover:bg-accent focus-visible:outline-none focus-visible:bg-accent"
                  >
                    <span className="truncate">{reason.label}</span>
                    {isArrivalQueue(reason.key) && newFor(reason.key) > 0 && (
                      <span className={NEW_BADGE_CLASS}>{formatNew(newFor(reason.key))}</span>
                    )}
                    <span className="font-mono ml-auto font-semibold text-muted-foreground">
                      {atLeast(reason.count)}
                    </span>
                  </button>
                ) : (
                  // A residual bucket with no single lens — a count, not a preset. Only
                  // `other` ("hidden by this view") reaches this branch now.
                  <div
                    key={reason.key}
                    role="presentation"
                    className="flex items-center gap-2 px-2 py-1.5 text-[13px] text-muted-foreground"
                  >
                    <span className="truncate">{reason.label}</span>
                    <span className="font-mono ml-auto font-semibold">
                      {atLeast(reason.count)}
                    </span>
                  </div>
                )
              )}
              {/**
               * The subset row stays SEPARATE and below the border — it is not a bucket
               * total and must not read as one — but it is no longer inert. Its filters
               * clear the lens, which is the one destination guaranteed to contain these
               * rows, so the row says `clear the view` instead of naming a lens it does
               * not have. A dead number under "Show instead" was the original complaint.
               */}
              {subsets.map((reason) =>
                reason.filters ? (
                  <button
                    key={reason.key}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpen(false);
                      onJump(reason.filters as Partial<FilterState>, reason.needsListView);
                    }}
                    className="flex items-center gap-2 w-full px-2 py-1.5 mt-1 border-t border-border text-[12.5px] text-left text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:bg-accent"
                  >
                    <span className="truncate">{reason.label}</span>
                    <span className="shrink-0 text-[11px] text-muted-foreground/70">
                      clear the view
                    </span>
                    <span className="font-mono ml-auto font-semibold">
                      {atLeast(reason.count)}
                    </span>
                  </button>
                ) : (
                  <div
                    key={reason.key}
                    role="presentation"
                    className="flex items-center gap-2 px-2 py-1.5 mt-1 border-t border-border text-[12.5px] text-muted-foreground"
                  >
                    <span className="truncate">{reason.label}</span>
                    <span className="font-mono ml-auto font-semibold">
                      {atLeast(reason.count)}
                    </span>
                  </div>
                )
              )}
              {destinations.length > 0 && (
                <div className="px-2 pt-1.5 pb-1 mt-0.5 border-t border-border text-[11.5px] leading-snug text-muted-foreground/80">
                  Each one sets a lens and lands in the filter bar as a token you can remove.
                  {/*
                    Say it before someone adds it up. Each figure is the size of its WHOLE
                    bucket, not its overlap with the hidden set, and a row can fall into
                    several — on one workspace these summed to 5,887 against 3,009 hidden.
                    Now that the button shows the real total, that mismatch is on screen and
                    unexplained silence would read as a bug.
                  */}
                  {/*
                    ⚠️ Says they will not MATCH, never that they add up to more. An earlier
                    draft asserted "more than N" — which is not guaranteed. Each figure is the
                    size of its whole bucket, so the rows usually exceed the total, but when
                    most hidden rows fall into `other` (which is a subset row, not a
                    destination) the destinations can sum to LESS. Asserting a direction the
                    data does not guarantee puts a falsifiable claim on screen, which is the
                    same class of bug as the badge this PR fixes.
                  */}
                  {destinations.length > 1 && !capped && (
                    <span className="block mt-0.5">
                      Each figure is the size of its whole bucket, so they will not add up to{' '}
                      {scope.hidden.toLocaleString()}.
                    </span>
                  )}
                  {capped && (
                    <span className="block mt-0.5">
                      So many threads match that only the newest were counted: each figure is at
                      least this many.
                      {/*
                        Capped figures still overlap (a resolved thread mined from the knowledge
                        base counts under both): on a customer's workspace (2026-11) 3+, 2+, 1+
                        and 140+ summed past the 144+ on the button with nothing saying why.
                        No number here: a floor cannot carry a sum claim.
                      */}
                      {destinations.length > 1 &&
                        ' A thread can count under more than one, so they will not add up to the total.'}
                    </span>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
