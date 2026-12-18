/**
 * What is selected, and what the server says can be done with it.
 *
 * Two rules the board forced:
 *  - a selection SURVIVES a refresh (marking one thread read refreshes the board; the other 14
 *    must stay picked), and
 *  - a selection is CLEARED when the scope changes (a filter or department switch shows
 *    different threads, so the ids from before are about rows the agent can no longer see).
 *
 * The per-action counts come from the server's preview, never from a rule here — see
 * `bulkActions.ts`.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { previewSelection } from '@/features/messages/services/bulkBatches';
import { logger } from '@/lib/logger';
import { BULK_ACTIONS, type BulkAction, type BulkPreview } from './bulkActions';

/** Long enough to swallow a run of clicks, short enough that the bar feels immediate. */
const PREVIEW_DEBOUNCE_MS = 250;

export type BulkSelection = {
  selectedIds: number[];
  isSelected: (id: number) => boolean;
  toggle: (id: number) => void;
  /**
   * Shift-click: set every id between the ANCHOR (the last one toggled) and `id` to the state
   * `id` is moving to, in the order `orderedIds` gives — the order the rows are drawn in. No
   * anchor, or an anchor that is not in `orderedIds` (another Kanban column, a row that has
   * left the list, the previous page), and it is an ordinary single toggle.
   */
  toggleRange: (id: number, orderedIds: readonly number[]) => void;
  clear: () => void;
  selectMany: (ids: number[]) => void;
  deselectMany: (ids: number[]) => void;
  /** Preview per action, or null while it is being fetched. */
  previews: Partial<Record<BulkAction, BulkPreview>>;
  loading: boolean;
};

/**
 * @param scopeKey anything that changes when the visible set of threads changes (filters,
 * department, tab). A change clears the selection.
 */
export const useBulkSelection = (scopeKey: string): BulkSelection => {
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [previews, setPreviews] = useState<Partial<Record<BulkAction, BulkPreview>>>({});
  /**
   * Which selection the previews describe. Without it the bar keeps the PREVIOUS selection's
   * counts until the new ones land, so it can read "6 selected" beside "Resolve 5 of 5" — two
   * numbers about two different selections, side by side.
   */
  const [previewKey, setPreviewKey] = useState('');
  const [loading, setLoading] = useState(false);

  /**
   * The last id toggled on its own — the start of the next shift-click range. A ref, not state:
   * it never draws anything, and a render per click to move it would be waste.
   */
  const anchorRef = useRef<number | null>(null);

  // A scope change makes the current ids meaningless — they name rows that are no longer on
  // screen. Skipped on the first render so mounting does not clear a selection restored elsewhere.
  const previousScope = useRef(scopeKey);
  useEffect(() => {
    if (previousScope.current === scopeKey) return;
    previousScope.current = scopeKey;
    anchorRef.current = null;
    setSelectedIds([]);
    setPreviews({});
    setPreviewKey('');
  }, [scopeKey]);

  const selectedKey = useMemo(() => selectedIds.join(','), [selectedIds]);

  // One preview request per action, so the bar can say "12 of 15" per action and hide the ones
  // that fit nothing. They run together; a slow one does not hold up the others.
  useEffect(() => {
    if (selectedIds.length === 0) {
      setPreviews({});
      setPreviewKey('');
      return;
    }
    let cancelled = false;
    setLoading(true);
    const ids = [...selectedIds];

    // ⛔ Debounced. Ticking five boxes is five renders, and each one would otherwise fire SEVEN
    // preview requests — 35 requests for one gesture, all but the last answering a selection
    // that no longer exists. One round per pause instead.
    const timer = setTimeout(() => {
      void Promise.all(
        BULK_ACTIONS.map(async (action) => {
          try {
            // A selection over 100 threads is previewed (and run) in batches of 100, except for
            // an action that is never split (bulkBatches.ts NOT_SPLIT). A selection changed
            // meanwhile stops the remaining batches of this preview.
            const response = await previewSelection(action, ids, () => !cancelled);
            return response.success ? ([action, response.data] as const) : null;
          } catch (err) {
            // A 403 is the ordinary answer for an action this agent may not run: the bar simply
            // does not offer it. Anything else is logged and treated the same way — an action we
            // cannot describe is one we must not offer.
            logger.debug(`[bulk] preview failed for ${action}`, err);
            return null;
          }
        })
      ).then((entries) => {
        if (cancelled) return;
        const next: Partial<Record<BulkAction, BulkPreview>> = {};
        for (const entry of entries) {
          if (entry) next[entry[0]] = entry[1];
        }
        setPreviews(next);
        setPreviewKey(ids.join(','));
        setLoading(false);
      });
    }, PREVIEW_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      setLoading(false);
    };
    // selectedKey is a stable string proxy for selectedIds' contents.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKey]);

  const toggle = useCallback((id: number) => {
    anchorRef.current = id;
    setSelectedIds((previous) =>
      previous.includes(id) ? previous.filter((entry) => entry !== id) : [...previous, id]
    );
  }, []);

  const toggleRange = useCallback(
    (id: number, orderedIds: readonly number[]) => {
      const anchor = anchorRef.current;
      const from = anchor === null ? -1 : orderedIds.indexOf(anchor);
      const to = orderedIds.indexOf(id);
      if (from === -1 || to === -1) {
        toggle(id);
        return;
      }
      const span = orderedIds.slice(Math.min(from, to), Math.max(from, to) + 1);
      anchorRef.current = id;
      setSelectedIds((previous) => {
        // The clicked row decides the direction, as in every mail client: ticking it ticks
        // the range, unticking it unticks the range.
        if (!previous.includes(id)) return [...new Set([...previous, ...span])];
        const drop = new Set(span);
        return previous.filter((entry) => !drop.has(entry));
      });
    },
    [toggle]
  );

  const selectMany = useCallback((ids: number[]) => {
    setSelectedIds((previous) => [...new Set([...previous, ...ids])]);
  }, []);

  const deselectMany = useCallback((ids: number[]) => {
    const drop = new Set(ids);
    setSelectedIds((previous) => previous.filter((entry) => !drop.has(entry)));
  }, []);

  const clear = useCallback(() => {
    anchorRef.current = null;
    setSelectedIds([]);
    setPreviews({});
    setPreviewKey('');
  }, []);

  const isSelected = useCallback((id: number) => selectedIds.includes(id), [selectedIds]);

  // Stale previews are withheld rather than shown: an action bar describing a selection the
  // agent has already changed is worse than one that says it is still working.
  const current = previewKey === selectedKey;
  return {
    selectedIds,
    isSelected,
    toggle,
    toggleRange,
    clear,
    selectMany,
    deselectMany,
    previews: current ? previews : {},
    loading: loading || !current,
  };
};
