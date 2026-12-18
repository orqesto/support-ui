/**
 * The split bulk run this tab is sending right now (bulkBatches.ts `runInBatches`): which action,
 * which batch, and how many threads have had their answer. The confirm dialog shows it while the
 * run works ("Batch 2 of 3 · 100 of 250 threads done"), so a long run is not a bare "Working…".
 *
 * Batches not sent yet are lost if the page goes away: the browser does not finish them. So while
 * any remain, the page asks before it is closed or reloaded (beforeunload), and the count of
 * unsent threads and the action are kept in sessionStorage. A reload anyway: the threads page says
 * once how many were not sent (`takeUnsentBatchNotice`). Only the count and the action are stored,
 * never ids. A stored value that is corrupt or from another shape is dropped and removed; storage
 * that is full or blocked leaves the run working without the after-reload notice.
 */
import { create } from 'zustand';
import { BULK_ACTIONS, type BulkAction } from '@/lib/bulkActions';

export const BULK_UNSENT_STORAGE_KEY = 'odly.bulkUnsent';

export type BulkBatchProgress = {
  action: BulkAction;
  /** The batch being sent, from 1. */
  batch: number;
  of: number;
  /** Threads whose batch has answered (applied, refused or failed). */
  done: number;
  total: number;
};

/** What a reload interrupted: the action, and how many threads were in batches never sent. */
export type UnsentBatches = { action: BulkAction; unsent: number };

const removeStored = () => {
  try {
    sessionStorage.removeItem(BULK_UNSENT_STORAGE_KEY);
  } catch {
    /* storage blocked: there is nothing stored to remove */
  }
};

const storeUnsent = (record: UnsentBatches | null) => {
  if (!record) {
    removeStored();
    return;
  }
  try {
    sessionStorage.setItem(BULK_UNSENT_STORAGE_KEY, JSON.stringify(record));
  } catch {
    // Full or blocked: no notice after a reload, and no OLDER count left to be told instead.
    removeStored();
  }
};

const parseUnsent = (raw: string): UnsentBatches | null => {
  const parsed = JSON.parse(raw) as Partial<Record<keyof UnsentBatches, unknown>> | null;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const { action, unsent } = parsed;
  if (typeof action !== 'string' || !(BULK_ACTIONS as readonly string[]).includes(action))
    return null;
  if (typeof unsent !== 'number' || !Number.isSafeInteger(unsent) || unsent <= 0) return null;
  return { action: action as BulkAction, unsent };
};

/**
 * What the last page load of this tab left unsent, ONCE: the record is removed as it is read, so
 * a second mount (or a second reload) says nothing. Null when nothing was left, or the stored
 * value cannot be read (it is removed too).
 */
export const takeUnsentBatchNotice = (): UnsentBatches | null => {
  let raw: string | null;
  try {
    raw = sessionStorage.getItem(BULK_UNSENT_STORAGE_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  let record: UnsentBatches | null = null;
  try {
    record = parseUnsent(raw);
  } catch {
    record = null;
  }
  removeStored();
  return record;
};

/** The browser's "Leave site?" question while batches remain unsent. */
const askBeforeLeaving = (event: BeforeUnloadEvent) => {
  event.preventDefault();
  // Older browsers ask only when returnValue is set.
  event.returnValue = '';
};
let asking = false;
const setAskBeforeLeaving = (ask: boolean) => {
  if (ask === asking) return;
  asking = ask;
  if (ask) window.addEventListener('beforeunload', askBeforeLeaving);
  else window.removeEventListener('beforeunload', askBeforeLeaving);
};

interface BulkBatchRunStore {
  progress: BulkBatchProgress | null;
  /**
   * Batch `batch` of `of` is being sent; `done` threads have had their answer so far, `unsent`
   * are in later batches. While `unsent` > 0 the page asks before it is left, and the count is
   * kept for the notice after a reload.
   */
  sending: (progress: BulkBatchProgress, unsent: number) => void;
  /** The run is over (every batch answered, or it stopped): nothing is left unsent. */
  end: () => void;
}

export const useBulkBatchRunStore = create<BulkBatchRunStore>((set) => ({
  progress: null,
  sending: (progress, unsent) => {
    storeUnsent(unsent > 0 ? { action: progress.action, unsent } : null);
    setAskBeforeLeaving(unsent > 0);
    set({ progress });
  },
  end: () => {
    storeUnsent(null);
    setAskBeforeLeaving(false);
    set({ progress: null });
  },
}));
