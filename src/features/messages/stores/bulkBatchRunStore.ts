/**
 * The split bulk run this tab is sending right now (bulkBatches.ts `runInBatches`): which action,
 * which batch, and how many threads have had their answer. The confirm dialog shows it while the
 * run works ("Batch 2 of 3 · 100 of 250 threads done"), so a long run is not a bare "Working…".
 *
 * Batches not sent yet are lost if the page goes away: the browser does not finish them. So while
 * any remain, the page asks before it is closed or reloaded (beforeunload), and the count of
 * unsent threads and the action are kept in sessionStorage. A reload anyway: the threads page says
 * once how many were not sent (`takeUnsentBatchNotice`; a duplicated tab whose original still
 * sends says nothing). Only the count and the action are stored,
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
 * is still sending (review 5 re-review, LOW-R2). Before it says "cut short by a reload", the copy
 * asks over a BroadcastChannel whether that page load is still running, and the running tab
 * answers. No answer within UNSENT_ASK_WAIT_MS means the page load is gone (a real reload or a
 * closed tab). The channel carries only a page-load id, never ids or counts. A browser without
 * BroadcastChannel keeps the earlier behaviour: the record is said.
 */
const RUN_CHANNEL = 'odly.bulkRun';
/** How long the copy waits for an answer. A live tab answers in milliseconds. */
export const UNSENT_ASK_WAIT_MS = 500;

type RunMessage = { type: 'ask' | 'alive'; load: string };
const isRunMessage = (data: unknown): data is RunMessage => {
  if (!data || typeof data !== 'object') return false;
  const { type, load } = data as Partial<Record<keyof RunMessage, unknown>>;
  return (type === 'ask' || type === 'alive') && typeof load === 'string';
};
const channelsWork = () => typeof globalThis.BroadcastChannel === 'function';

/** The channel on which THIS page load answers "still running?" while its run is sending. */
let answering: BroadcastChannel | null = null;
const setAnswering = (on: boolean) => {
  if (!on) {
    answering?.close();
    answering = null;
    return;
  }
  if (answering || !channelsWork()) return;
  try {
    const channel = new BroadcastChannel(RUN_CHANNEL);
    channel.onmessage = (event: MessageEvent<unknown>) => {
      if (isRunMessage(event.data) && event.data.type === 'ask' && event.data.load === PAGE_LOAD_ID)
        channel.postMessage({ type: 'alive', load: PAGE_LOAD_ID } satisfies RunMessage);
    };
    answering = channel;
  } catch {
    /* no channel: a duplicated tab then says the record, as before */
  }
};

/** Whether another tab answers that page load `load` is still sending its run. */
const isStillRunning = (load: string): Promise<boolean> =>
  new Promise((resolve) => {
    let channel: BroadcastChannel;
    try {
      channel = new BroadcastChannel(RUN_CHANNEL);
    } catch {
      resolve(false);
      return;
    }
    const settle = (running: boolean) => {
      clearTimeout(timer);
      channel.close();
      resolve(running);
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
 * when another tab answers that it is that page load and still sending: this tab is its duplicate,
 * and the copied record is removed. A call while one is still waiting for its answer returns null
 * (a second mount at once must not say it twice).
 */
export const takeUnsentBatchNotice = async (): Promise<UnsentBatches | null> => {
  if (checking) return null;
  const record = readStored();
  if (!record || record.load === PAGE_LOAD_ID) return null;
  checking = true;
  try {
    const running = channelsWork() && (await isStillRunning(record.load));
    removeStoredOf(record.load);
    return running ? null : { action: record.action, unsent: record.unsent };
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
    setAnswering(true);
    set({ progress });
  },
  end: () => {
    storeUnsent(null);
    setAskBeforeLeaving(false);
    setAnswering(false);
    set({ progress: null });
  },
}));
