/**
 * The split bulk run this tab is sending right now (bulkBatches.ts `runInBatches`): which action,
 * which batch, and how many threads have had their answer. The confirm dialog shows it while the
 * run works ("Batch 2 of 3 · 100 of 250 threads done"), so a long run is not a bare "Working…".
 *
 * Batches not sent yet are lost if the page goes away: the browser does not finish them. So while
 * any remain, the page asks before it is closed or reloaded (beforeunload), and the count of
 * unsent threads and the action are kept in sessionStorage. A reload anyway: the threads page says
 * once how many were not sent (`takeUnsentBatchNotice`; a duplicated tab whose original is still
 * open says nothing). Only the count and the action are stored,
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

/**
 * This page load's id, stored with the record. ⛔ The record is written while a run is in
 * progress, and the run goes on across in-app navigation: Back and Forward to the threads page
 * mount the notice again in the SAME page load, while batches are still being sent. Only a record
 * from ANOTHER page load (a real reload) was cut short.
 */
const PAGE_LOAD_ID =
  typeof globalThis.crypto?.randomUUID === 'function'
    ? globalThis.crypto.randomUUID()
    : `${Date.now()}-${Math.random()}`;

type StoredUnsent = UnsentBatches & { load: string };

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
    const stored: StoredUnsent = { ...record, load: PAGE_LOAD_ID };
    sessionStorage.setItem(BULK_UNSENT_STORAGE_KEY, JSON.stringify(stored));
  } catch {
    // Full or blocked: no notice after a reload, and no OLDER count left to be told instead.
    removeStored();
  }
};

const parseUnsent = (raw: string): StoredUnsent | null => {
  const parsed = JSON.parse(raw) as Partial<Record<keyof StoredUnsent, unknown>> | null;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const { action, unsent, load } = parsed;
  if (typeof load !== 'string' || load.length === 0) return null;
  if (typeof action !== 'string' || !(BULK_ACTIONS as readonly string[]).includes(action))
    return null;
  if (typeof unsent !== 'number' || !Number.isSafeInteger(unsent) || unsent <= 0) return null;
  return { action: action as BulkAction, unsent, load };
};

/**
 * A DUPLICATED tab copies sessionStorage, so the copy finds the record of a run the ORIGINAL tab
 * sent (review 5 re-review, LOW-R2). Before it says "cut short by a reload", the copy asks over a
 * BroadcastChannel whether that page load is still alive. A page load that has started a split
 * run answers for the rest of its life, with its run's state: 'running' or 'finished'. Either
 * answer means the original tab is alive (a copy whose threads page mounts after the original's
 * run ended must not say it either, re-review 2). No answer within UNSENT_ASK_WAIT_MS means the
 * page load is gone (a real reload or a closed tab). The channel carries only a page-load id and
 * that state, never ids or counts. A browser without BroadcastChannel keeps the earlier
 * behaviour: the record is said.
 */
const RUN_CHANNEL = 'odly.bulkRun';
/** How long the copy waits for an answer. A live tab answers in milliseconds. */
export const UNSENT_ASK_WAIT_MS = 500;

type RunState = 'running' | 'finished';
type RunMessage = { type: 'ask'; load: string } | { type: 'alive'; load: string; state: RunState };
const isRunMessage = (data: unknown): data is RunMessage => {
  if (!data || typeof data !== 'object') return false;
  const { type, load, state } = data as Partial<Record<'type' | 'load' | 'state', unknown>>;
  if (typeof load !== 'string') return false;
  return type === 'ask' || (type === 'alive' && (state === 'running' || state === 'finished'));
};
const channelsWork = () => typeof globalThis.BroadcastChannel === 'function';

/**
 * The ONE channel on which this page load answers "still alive?": opened by its first split run,
 * kept until the page goes away (one per page load, never one per run or per mount).
 */
let answering: BroadcastChannel | null = null;
let runState: RunState = 'finished';
const setRunState = (state: RunState) => {
  runState = state;
  if (answering || state !== 'running' || !channelsWork()) return;
  try {
    const channel = new BroadcastChannel(RUN_CHANNEL);
    channel.onmessage = (event: MessageEvent<unknown>) => {
      if (isRunMessage(event.data) && event.data.type === 'ask' && event.data.load === PAGE_LOAD_ID)
        channel.postMessage({
          type: 'alive',
          load: PAGE_LOAD_ID,
          state: runState,
        } satisfies RunMessage);
    };
    // Node (the tests) only: an open channel must not keep the process alive. Browsers have no unref.
    (channel as BroadcastChannel & { unref?: () => void }).unref?.();
    answering = channel;
  } catch {
    /* no channel: a duplicated tab then says the record, as before */
  }
};

/** Whether another tab answers that page load `load` is still alive (running or finished). */
const isStillAlive = (load: string): Promise<boolean> =>
  new Promise((resolve) => {
    let channel: BroadcastChannel;
    try {
      channel = new BroadcastChannel(RUN_CHANNEL);
    } catch {
      resolve(false);
      return;
    }
    const settle = (alive: boolean) => {
      clearTimeout(timer);
      channel.close();
      resolve(alive);
    };
    const timer = setTimeout(() => settle(false), UNSENT_ASK_WAIT_MS);
    channel.onmessage = (event: MessageEvent<unknown>) => {
      if (isRunMessage(event.data) && event.data.type === 'alive' && event.data.load === load)
        settle(true);
    };
    channel.postMessage({ type: 'ask', load } satisfies RunMessage);
  });

/** The stored record, if it can be read; a value that cannot is removed. */
const readStored = (): StoredUnsent | null => {
  let raw: string | null;
  try {
    raw = sessionStorage.getItem(BULK_UNSENT_STORAGE_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  let record: StoredUnsent | null = null;
  try {
    record = parseUnsent(raw);
  } catch {
    record = null;
  }
  if (!record) removeStored();
  return record;
};

/** Removes the record only if it is still page load `load`'s (a newer run of this tab stays). */
const removeStoredOf = (load: string) => {
  if (readStored()?.load === load) removeStored();
};

let checking = false;

/**
 * What an EARLIER page load of this tab left unsent, ONCE: the record is removed as it is read,
 * so a second mount (or a second reload) says nothing. Null when nothing was left, when the stored
 * value cannot be read (it is removed too), or when the record is this page load's own: its run is
 * still sending (the threads page was mounted again by in-app navigation), and it stays. Null too
 * when another tab answers that it is that page load (still sending, or finished): this tab is its duplicate,
 * and the copied record is removed. A call while one is still waiting for its answer returns null
 * (a second mount at once must not say it twice).
 */
export const takeUnsentBatchNotice = async (): Promise<UnsentBatches | null> => {
  if (checking) return null;
  const record = readStored();
  if (!record || record.load === PAGE_LOAD_ID) return null;
  checking = true;
  try {
    const alive = channelsWork() && (await isStillAlive(record.load));
    removeStoredOf(record.load);
    return alive ? null : { action: record.action, unsent: record.unsent };
  } finally {
    checking = false;
  }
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
    setRunState('running');
    set({ progress });
  },
  end: () => {
    storeUnsent(null);
    setAskBeforeLeaving(false);
    setRunState('finished');
    set({ progress: null });
  },
}));
