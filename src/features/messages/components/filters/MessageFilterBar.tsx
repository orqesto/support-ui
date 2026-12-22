import { Plus, SlidersHorizontal, Search, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ViewPill } from '@/components/shared/ViewPill';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { FilterSheet } from './FilterSheet';
import { FilterToken } from './FilterToken';
import { FilterTokenBar } from './FilterTokenBar';
import { SurfaceCount } from './SurfaceCount';
import { RECEIVED_KEYS, buildFilterDefs } from './filterSchema';
import { clearPatch, tokensOf } from './filterTokens';
import { useFilterOptions } from './useFilterOptions';
import {
  BUILT_IN_VIEWS,
  nameForSearchView,
  snapshotForMode,
  viewAppliesTo,
  viewIsActive,
  viewKey,
  type SavedView,
} from './savedViews';
import { useRecentSearches } from './useRecentSearches';
import { useSavedViews } from './useSavedViews';
import type { FilterState } from '@/features/messages/stores/messagesStore';
import { useLeadsHidden } from '@/features/messages/hooks/useLeadsHidden';
import { normalizeAiStateCsv } from '@/features/messages/hooks/useMessagesUrlSync';
import { readFilterSignals } from '@/features/messages/hooks/readFilterSignals';
import { reconcileSignalFilters } from './reconcileSignalFilters';
import { servesThreadSignals } from '../aiStateOptions';
import { useThreadViewCounts } from '@/features/messages/hooks/useThreadViewCounts';

/**
 * The inbox filter surface — a token bar on desktop, a drawer on mobile.
 *
 * Drop-in for the old `MessageFilters` panel. It writes the same `FilterState` keys
 * through the same `onFilterChange`, so URL sync, the query layer and the store are
 * untouched; only the way you reach a filter changed.
 */
/**
 * What applying a view writes, for the backend that answers (`served`: it serves the thread
 * signals). Views were read through migrateSignalFilters (savedViews.ts), so an old value already
 * reads as the served one; for an older backend the AI State keeps its first value that backend
 * knows, and Made by goes (normalizeAiStateCsv).
 */
const viewPatch = (view: SavedView, served: boolean): Partial<FilterState> => {
  const raw = (view.filters as { aiState?: string }).aiState;
  if (raw === undefined) return view.filters;
  const aiState = normalizeAiStateCsv(raw, served) ?? 'all';
  if (served) return { ...view.filters, aiState };
  const { madeBy: _madeBy, ...rest } = view.filters;
  return { ...rest, aiState };
};

const namesAiState = (view: SavedView): boolean =>
  (view.filters as { aiState?: string }).aiState !== undefined;

export const MessageFilterBar = ({
  filters,
  pagination,
  activeFilterCount,
  clearableFilterCount = activeFilterCount,
  isKanban = false,
  liveSearch = true,
  onFilterChange,
  onFilterPatch,
  onCommitSearch,
  onClearFilters,
  showCount = true,
  leadingViews,
  countViews,
  trailingViews,
}: {
  filters: FilterState;
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalCapped?: boolean;
    countTimedOut?: boolean;
  };
  activeFilterCount: number;
  clearableFilterCount?: number;
  isKanban?: boolean;
  /** Search as you type — on for the thread list only (see FilterTokenBar). */
  liveSearch?: boolean;
  onFilterChange: (key: string, value: string | boolean) => void;
  /** A several-key write. Applying a view, the date range and clearing a negated filter
   *  all move more than one field, and each should be one change to the list. */
  onFilterPatch: (patch: Partial<FilterState>) => void;
  onCommitSearch: (text: string) => void;
  onClearFilters: () => void;
  /**
   * Render the surface count at the end of the views row. The Messages page passes false: in
   * list v2 the count sits in the page header beside the view switch (`SurfaceCount`).
   */
  showCount?: boolean;
  /** Views drawn before the saved ones (the thread list's Needs us · All). */
  leadingViews?: ReactNode;
  /**
   * Put a count on each view: the rows the list shows once it is clicked (views MERGE, so that
   * is the current filters with the view's applied). `refreshKey` re-counts when the list is
   * re-read. The thread list only — the board has its own counts.
   */
  /** `enabled: false` holds the counts (and their numbers) while the list is being read. */
  countViews?: { refreshKey: unknown; enabled?: boolean };
  /** Drawn after the saved views (the thread list's Triage menu). */
  trailingViews?: ReactNode;
}) => {
  const dynamic = useFilterOptions();
  const leadsHidden = useLeadsHidden();
  const defs = useMemo(() => buildFilterDefs({ ...dynamic, leadsHidden }), [dynamic, leadsHidden]);
  const tokens = useMemo(() => tokensOf(defs, filters, isKanban), [defs, filters, isKanban]);

  const [sheetOpen, setSheetOpen] = useState(false);
  const {
    views: userViews,
    source: viewSource,
    error: viewError,
    saveView,
    removeView,
  } = useSavedViews();
  const recentSearches = useRecentSearches();

  // A view of just this search — applying it MERGES, so other filters stay as set.
  const saveSearchAsView = useCallback(
    (text: string) => {
      const name = nameForSearchView(text, userViews);
      if (name) void saveView(name, { search: text });
    },
    [userViews, saveView]
  );
  const [namingView, setNamingView] = useState(false);
  const [viewName, setViewName] = useState('');

  const views = useMemo(
    () => [...BUILT_IN_VIEWS, ...userViews].filter((view) => viewAppliesTo(view, isKanban)),
    [userViews, isKanban]
  );

  // Every signal on until the workspace's answer lands (`signalsState`); `null` is an older
  // backend. A view naming an AI State waits for the answer, at most FILTER_SIGNALS_WAIT_MS (the
  // read is the shared one already in flight, not a request of its own).
  const signals = dynamic.signals ?? null;
  const signalsState = dynamic.signalsState ?? 'known';
  const served = servesThreadSignals(signals);

  // Once the answer is in, what was set before it (a link, a view, the stored filters) is made to
  // fit it: an older backend keeps one AI State and none of the signal filters; a filter whose
  // signal is off goes. Never on a failed read: that is every signal on.
  useEffect(() => {
    if (signalsState !== 'known') return;
    const patch = reconcileSignalFilters(filters, signals);
    if (patch) onFilterPatch(patch);
  }, [signalsState, signals, filters, onFilterPatch]);

  /**
   * A view MERGES into the current filters — it does not replace them.
   *
   * Replacing meant Mine followed by Breached silently dropped Mine, while the same two
   * filters picked from the menu combined fine. Two ways to set a filter that disagree
   * is worse than either rule on its own. Two views naming the SAME key (Mine and
   * Unassigned) still swap it, because the second write simply overwrites the first.
   *
   * Read from the VIEW, not from the schema: a select with no options is dropped from
   * the schema, and Assignee has none until its fetch returns, so driving this off
   * `defs` skipped the assignee half of Mine on first paint.
   */
  const applyView = useCallback(
    (view: SavedView) => {
      if (signalsState === 'known' || !namesAiState(view)) {
        onFilterPatch(viewPatch(view, served));
        return;
      }
      // Not in yet: an older backend (`null`) gets one value; unknown past the wait, several.
      void readFilterSignals().then((read) =>
        onFilterPatch(viewPatch(view, servesThreadSignals(read)))
      );
    },
    [onFilterPatch, signalsState, served]
  );

  // Each view's count is the total of the list its click lands on — the same patch, merged.
  const countRequests = useMemo(
    () =>
      countViews
        ? views.map((view) => ({
            key: viewKey(view),
            filters: { ...filters, ...viewPatch(view, served) },
          }))
        : [],
    [countViews, views, filters, served]
  );
  // Held while a view's AI State cannot be read yet (at most FILTER_SIGNALS_WAIT_MS), so its count
  // is asked once, for the right list.
  const countsReady = signalsState !== 'loading' || !views.some(namesAiState);
  const viewCounts = useThreadViewCounts(
    countRequests,
    countViews?.refreshKey,
    !!countViews && countViews.enabled !== false && countsReady
  );

  /** Clicking a lit pill removes exactly that view's filters and leaves the rest. */
  const unapplyView = useCallback(
    (view: SavedView) => {
      const patch: Record<string, unknown> = {};
      for (const key of Object.keys(view.filters)) {
        const def = defs.find((row) => row.key === key);
        if (def) {
          Object.assign(patch, clearPatch(def, filters));
        } else if ((RECEIVED_KEYS as readonly string[]).includes(key)) {
          // Not schema keys — the Received control owns all three, and a date bound
          // clears to absent rather than to the string 'all'.
          patch[key] = undefined;
        } else if (key === 'negate') {
          patch.negate = '';
        } else {
          patch[key] = 'all';
        }
      }
      // A view saved on top of Needs us carries it; un-clicking the view goes back to Needs us,
      // not All — Needs us is the landing view, not one of the view's own filters (review #724).
      if (view.filters.lifecycle === 'needs_us' && patch.lifecycle !== undefined) delete patch.lifecycle;
      onFilterPatch(patch as Partial<FilterState>);
    },
    [defs, filters, onFilterPatch]
  );

  const saveCurrentView = () => {
    const name = viewName.trim();
    if (!name) return;
    const snapshot: Record<string, unknown> = {};
    for (const token of tokens) {
      // `received` is a control, not a field — snapshot the three it stands for. Reading
      // filters['received'] would have stored `undefined` and saved a view with a
      // Received token that does nothing.
      const keys: string[] = token.def.kind === 'date' ? [...RECEIVED_KEYS] : [token.def.key];
      if (token.def.sub) keys.push(token.def.sub.key);
      for (const key of keys) snapshot[key] = (filters as Record<string, unknown>)[key];
    }
    // Only the inversions this view actually carries. Copying the whole `negate` CSV
    // would smuggle in an inversion for a filter the view does not set, and it would
    // apply the moment someone set that filter.
    // Needs us has no token (its pill says it), so it is not in the loop above — keep it, or a
    // view saved on top of it silently widens to every status.
    if (filters.lifecycle === 'needs_us') snapshot.lifecycle = 'needs_us';
    const negated = tokens.filter((token) => token.negated).map((token) => token.def.key);
    if (negated.length > 0) snapshot.negate = negated.join(',');
    // ⛔ Never an empty view: `{}` matches every filter state, so its pill would be lit forever
    // and clicking it would do nothing (review of #721).
    if (tokens.length === 0) return;
    // Only what can act in this mode, or the board hides the view it just saved.
    const forMode = snapshotForMode(snapshot, isKanban);
    if (Object.keys(forMode).length === 0) return;
    void saveView(name, forMode as Partial<FilterState>);
    setNamingView(false);
    setViewName('');
  };

  const { total } = pagination;

  /** Saved-view pills, Save as view and Clear all — shared by the desktop row and the phone. */
  const viewPills = views.map((view) => {
    // Against what applying it writes: a view saved with `needs_review` applies the review values.
    const on = viewIsActive({ ...view, filters: viewPatch(view, served) }, filters);
    return (
      <span key={viewKey(view)} className="inline-flex relative items-center shrink-0 group/view">
        <ViewPill
          on={on}
          count={countViews ? viewCounts[viewKey(view)] : undefined}
          // A lit pill toggles OFF. `viewIsActive` is an exact match, so when it
          // is lit the active filters ARE the view — clearing everything and
          // clearing "just the view" are the same set.
          onClick={() => (on ? unapplyView(view) : applyView(view))}
        >
          {view.name}
        </ViewPill>
        {!view.builtIn && (
          <Button
            variant="ghost"
            onClick={() => void removeView(view)}
            aria-label={`Delete view ${view.name}`}
            className="grid absolute -top-1 -right-1 place-items-center p-0 w-4 h-4 rounded-full opacity-0 transition-opacity bg-muted text-muted-foreground group-hover/view:opacity-100 hover:text-destructive"
          >
            <X className="w-2.5 h-2.5" />
          </Button>
        )}
      </span>
    );
  });

  return (
    <div data-testid="message-filter-bar">
      {/* Messages list v2: the token field and the views on ONE row. The bar was a card of its
          own with the views on a row above the field; the field is the bordered element now,
          the views ride its right end and wrap under it when the column is narrow (the split
          layout). On a phone the order is search · views · tokens, each its own strip. The
          views render ONCE for both — two copies would be two sets of pills to keep in step. */}
      <div className="flex flex-wrap gap-2 items-start">
        {/* ── desktop: the token bar ── */}
        <div className="hidden md:block flex-[1_1_420px] min-w-0">
          <FilterTokenBar
            defs={defs}
            filters={filters}
            isKanban={isKanban}
            onFilterChange={onFilterChange}
            onFilterPatch={onFilterPatch}
            onCommitSearch={onCommitSearch}
            recent={recentSearches.recent}
            onSearchSettled={recentSearches.record}
            onRemoveRecent={recentSearches.remove}
            onClearRecent={recentSearches.clear}
            onSaveSearchAsView={saveSearchAsView}
            liveSearch={liveSearch}
          />
        </div>

        {/* ── mobile: a search pill and a filter button ── */}
        <div className="flex md:hidden gap-2 items-center w-full">
          <Button
            variant="ghost"
            onClick={() => setSheetOpen(true)}
            className="flex flex-1 gap-2 justify-start items-center px-3 h-[42px] rounded-[10px] border border-border bg-card"
          >
            <Search className="w-4 h-4 text-muted-foreground" />
            <span className="text-[14.5px] text-muted-foreground/70 truncate">
              {filters.search?.trim() ? filters.search.trim() : 'Search threads'}
            </span>
          </Button>
          <Button
            variant="ghost"
            onClick={() => setSheetOpen(true)}
            aria-label="Filters"
            className="grid relative place-items-center p-0 w-[42px] h-[42px] rounded-[10px] border shrink-0 border-border bg-card"
          >
            <SlidersHorizontal className="w-4 h-4" />
            {activeFilterCount > 0 && (
              <span className="grid absolute -top-1 -right-1 place-items-center w-4 h-4 rounded-full bg-primary text-primary-foreground text-[10px] font-bold">
                {activeFilterCount}
              </span>
            )}
          </Button>
        </div>

        {/* ── the views, Save as view, Clear all ── */}
        <div className="flex gap-1.5 items-center max-md:overflow-x-auto max-md:w-full max-md:-mx-3 max-md:px-3 md:flex-wrap md:min-h-[40px] [scrollbar-width:none]">
          {leadingViews}
          {viewPills}
          {trailingViews}
          {namingView ? (
            <span className="flex gap-1 items-center shrink-0">
              <span className="w-[140px]">
                <Input
                  autoFocus
                  value={viewName}
                  onChange={(event) => setViewName(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') saveCurrentView();
                    if (event.key === 'Escape') setNamingView(false);
                  }}
                  placeholder="View name"
                  aria-label="Name this view"
                  className="h-[30px] text-[13px]"
                />
              </span>
              <Button onClick={saveCurrentView} className="h-[30px] px-2.5 text-[12.5px]">
                Save
              </Button>
            </span>
          ) : (
            // Only when there is something a view can hold: a triage lane alone counts as a
            // filter but has no token, and saving it silently did nothing (review of #724).
            tokens.length > 0 && (
              <Button
                variant="ghost"
                onClick={() => setNamingView(true)}
                className="gap-1 h-7 px-2.5 shrink-0 text-[12.5px] text-muted-foreground hover:text-foreground"
              >
                <Plus className="w-3.5 h-3.5" />
                Save as view
              </Button>
            )
          )}
          {clearableFilterCount > 0 && (
            <Button
              variant="ghost"
              onClick={onClearFilters}
              className="h-7 px-2.5 shrink-0 text-[12.5px] text-muted-foreground hover:text-destructive"
            >
              Clear all
            </Button>
          )}
          {/* Worth saying out loud: in this mode the views are on THIS machine, and the next
              browser will not have them. It is a transient state — the window where this
              frontend is live and the endpoint is not — not a setting. */}
          {viewSource === 'local' && userViews.length > 0 && (
            <span className="shrink-0 text-[11.5px] text-muted-foreground/70">
              saved views on this device only
            </span>
          )}
          {showCount && <SurfaceCount pagination={pagination} isKanban={isKanban} />}
        </div>

        {/* ── mobile: the active filters as a strip of tokens ── */}
        {tokens.length > 0 && (
          <div className="flex md:hidden overflow-x-auto gap-1.5 pb-0.5 w-full -mx-3 px-3 [scrollbar-width:none]">
            {tokens.map((token) => (
              <FilterToken
                key={token.def.key}
                token={token}
                alwaysShowRemove
                onEdit={() => setSheetOpen(true)}
                onRemove={() => onFilterPatch(clearPatch(token.def, filters))}
              />
            ))}
          </div>
        )}
      </div>
      {viewError && <p className="mt-2 text-[12px] text-warning">{viewError}</p>}

      <FilterSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        defs={defs}
        filters={filters}
        isKanban={isKanban}
        resultCount={total}
        onFilterChange={onFilterChange}
        onFilterPatch={onFilterPatch}
        // The sheet commits on an explicit pick, so each one is a settled search.
        onCommitSearch={(text) => {
          onCommitSearch(text);
          recentSearches.record(text);
        }}
        onClearAll={onClearFilters}
      />
    </div>
  );
};
