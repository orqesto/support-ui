/**
 * The bulk Reanalyse run this tab is following: the ids its runs queued. The bulk runner adds to
 * it when a Reanalyse queues threads; the progress panel (useReanalyseProgress) reads it. Kept in
 * sessionStorage, so a reload of the page in the same tab keeps following the run.
 */
import { create } from 'zustand';

export const REANALYSE_STORAGE_KEY = 'odly.reanalyseRun';
/**
 * The most ids one run follows; the oldest are dropped first. A bulk Reanalyse is split into
 * batches of 100 (bulkBatches.ts), so a run can pass the server's 1,000 ids per progress check —
 * bulkService.reanalyseProgress checks in slices of 1,000 and adds them up.
 */
export const MAX_TRACKED = 5000;

export type ReanalyseRun = { ids: number[]; startedAt: number };

const readStored = (): ReanalyseRun | null => {
  try {
    const raw = sessionStorage.getItem(REANALYSE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ReanalyseRun>;
    if (!Array.isArray(parsed.ids) || typeof parsed.startedAt !== 'number') return null;
    const ids = parsed.ids.filter((id): id is number => Number.isInteger(id) && id > 0);
    return ids.length > 0 ? { ids, startedAt: parsed.startedAt } : null;
  } catch {
    return null;
  }
};

const store = (run: ReanalyseRun | null) => {
  try {
    if (run) sessionStorage.setItem(REANALYSE_STORAGE_KEY, JSON.stringify(run));
    else sessionStorage.removeItem(REANALYSE_STORAGE_KEY);
  } catch {
    /* storage full or blocked: the panel still works until a reload */
  }
};

interface ReanalyseRunStore {
  run: ReanalyseRun | null;
  /** Every tracked thread has finished (the panel then says so until it is hidden). */
  finished: boolean;
  /**
   * Add the ids a bulk Reanalyse just queued. A running run is joined (one panel, one total); a
   * finished one is replaced by a new run.
   */
  track: (ids: number[]) => void;
  /** Nothing is pending any more: a reload shows no stale panel. */
  finish: () => void;
  /** Hide the panel and stop following the run. */
  dismiss: () => void;
  /** Read sessionStorage again (tests). */
  reloadForTests: () => void;
}

export const useReanalyseRunStore = create<ReanalyseRunStore>((set, get) => ({
  run: readStored(),
  finished: false,
  track: (ids) => {
    if (ids.length === 0) return;
    const { run, finished } = get();
    const keep = run && !finished ? run : { ids: [], startedAt: Date.now() };
    const next = {
      ids: [...new Set([...keep.ids, ...ids])].slice(-MAX_TRACKED),
      startedAt: keep.startedAt,
    };
    store(next);
    set({ run: next, finished: false });
  },
  finish: () => {
    store(null);
    set({ finished: true });
  },
  dismiss: () => {
    store(null);
    set({ run: null, finished: false });
  },
  reloadForTests: () => set({ run: readStored(), finished: false }),
}));
