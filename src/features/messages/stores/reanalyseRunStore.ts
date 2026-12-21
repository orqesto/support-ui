/**
 * The bulk Reanalyse run this tab is following: the ids its runs queued, when the run started,
 * and the progress checks seen so far (the time-left estimate reads the pace from them). The bulk
 * runner adds to it when a Reanalyse queues threads; the progress panel (useReanalyseProgress)
 * reads it.
 *
 * Kept in sessionStorage (owner decision 2026-12-18): a reload of the page in the SAME tab keeps
 * following the run, with the pace it had shown, and the record is removed when the run finishes
 * or is hidden. Another tab does not see it (sessionStorage is per tab). A stored value that is
 * corrupt, from another shape or unreadable is dropped, never guessed at; storage that is full or
 * blocked leaves the panel working in memory until the next reload.
 *
 * ⛔ A run belongs to the workspace and the person that started it (release audit 2026-12-21):
 * stored with both, dropped when read under another, and cleared on a switch of either (a sign-out
 * too). The workspace switcher reloads the page, and sessionStorage outlives that: the panel then
 * asked about the previous workspace's ids, the server counted every one as gone, and the run
 * read "merged or deleted".
 */
import { create } from 'zustand';
import { identityScope, onIdentitySwitch } from '@/stores/identityScope';

export const REANALYSE_STORAGE_KEY = 'odly.reanalyseRun';
/**
 * The most ids one run follows; the oldest are dropped first. A bulk Reanalyse is split into
 * batches of 100 (bulkBatches.ts), so a run can pass the server's 1,000 ids per progress check —
 * bulkService.reanalyseProgress checks in slices of 1,000 and adds them up.
 */
export const MAX_TRACKED = 5000;
/** The checks kept for the pace: the first one and the latest ones. */
export const MAX_SAMPLES = 20;

/** One check of the run: when (wall clock, so it still holds after a reload), and how many had finished. */
export type ProgressSample = { at: number; done: number };

export type ReanalyseRun = { ids: number[]; startedAt: number; samples: ProgressSample[] };

/** The stored record: the run, and whose it is (workspace and person; null when not known). */
type StoredRun = ReanalyseRun & { org: number | null; user: number | null };

const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0;
const isTime = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;

const readSamples = (raw: unknown): ProgressSample[] => {
  if (!Array.isArray(raw)) return [];
  const samples: ProgressSample[] = [];
  for (const entry of raw) {
    const sample = entry as Partial<ProgressSample> | null;
    // One bad sample makes the whole pace untrustworthy: start the pace again, keep the run.
    if (!sample || !isTime(sample.at) || !isCount(sample.done)) return [];
    samples.push({ at: sample.at, done: sample.done });
  }
  return samples.slice(0, MAX_SAMPLES);
};

const parseStored = (raw: string): ReanalyseRun | null => {
  const parsed = JSON.parse(raw) as Partial<Record<keyof StoredRun, unknown>> | null;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  if (!Array.isArray(parsed.ids) || !isTime(parsed.startedAt)) return null;
  // Another workspace's or person's run, or one that does not say whose it is: not this tab's now.
  const { org, user } = identityScope();
  if (parsed.org !== org || parsed.user !== user) return null;
  const ids = [
    ...new Set(parsed.ids.filter((id): id is number => Number.isInteger(id) && id > 0)),
  ].slice(-MAX_TRACKED);
  if (ids.length === 0) return null;
  // `samples` is absent from the first stored shape ({ ids, startedAt }): the run is kept, its
  // pace starts again.
  return { ids, startedAt: parsed.startedAt, samples: readSamples(parsed.samples) };
};

const removeStored = () => {
  try {
    sessionStorage.removeItem(REANALYSE_STORAGE_KEY);
  } catch {
    /* storage blocked: there is nothing stored to remove */
  }
};

const readStored = (): ReanalyseRun | null => {
  let raw: string | null;
  try {
    raw = sessionStorage.getItem(REANALYSE_STORAGE_KEY);
  } catch {
    return null; // storage blocked: nothing to restore
  }
  if (!raw) return null;
  let run: ReanalyseRun | null = null;
  try {
    run = parseStored(raw);
  } catch {
    run = null;
  }
  // A value this build cannot read is removed, so it is not read (and dropped) again on every load.
  if (!run) removeStored();
  return run;
};

const store = (run: ReanalyseRun | null) => {
  if (!run) {
    removeStored();
    return;
  }
  try {
    const stored: StoredRun = { ...run, ...identityScope() };
    sessionStorage.setItem(REANALYSE_STORAGE_KEY, JSON.stringify(stored));
  } catch {
    // Storage full or blocked: the panel works in memory until a reload. An OLDER record must not
    // survive in its place — after a reload it would show the run with a wrong total.
    removeStored();
  }
};

/** The first check and the latest ones: the pace is read from the first to the last. */
const keepSamples = (samples: readonly ProgressSample[]): ProgressSample[] =>
  samples.length <= MAX_SAMPLES ? [...samples] : [samples[0], ...samples.slice(-(MAX_SAMPLES - 1))];

interface ReanalyseRunStore {
  run: ReanalyseRun | null;
  /** Every tracked thread has finished (the panel then says so until it is hidden). */
  finished: boolean;
  /**
   * Add the ids a bulk Reanalyse just queued. A running run is joined (one panel, one total); a
   * finished one is replaced by a new run. `clickKey` names the click that queued them (one per
   * click, the same for each batch of a split run): once the panel is hidden, later batches of the
   * same click are not shown again; a NEW click shows the panel again.
   */
  track: (ids: number[], clickKey?: string) => void;
  /** A progress check answered: keep it for the pace (stored, so a reload keeps the pace). */
  addSample: (sample: ProgressSample) => void;
  /** Nothing is pending any more: a reload shows no stale panel. */
  finish: () => void;
  /** Hide the panel and stop following the run — for the rest of the clicks that made it, too. */
  dismiss: () => void;
  /** Read sessionStorage again (tests). */
  reloadForTests: () => void;
}

/** The clicks whose ids the panel follows now, and the clicks whose run the agent hid. */
const followed = new Set<string>();
const hidden = new Set<string>();

/**
 * The threads this tab asked to reanalyse in this page load (every id of the click, before the
 * request: "could not be queued" arrives while it is still open). The `conversation:ai_reanalysis`
 * event goes to the whole workspace and does not say who asked, so "Reanalyse did not run" is
 * said only for these and the followed run's ids (useHeaderEffects).
 */
const asked = new Set<number>();

/** Note the threads a bulk Reanalyse of this tab is about to ask for. */
export const noteReanalyseAsked = (ids: readonly number[]): void => {
  for (const id of ids) {
    asked.delete(id); // re-added last: the oldest are dropped first
    asked.add(id);
  }
  for (const id of asked) {
    if (asked.size <= MAX_TRACKED) break;
    asked.delete(id);
  }
};

/** Whether this tab asked to reanalyse thread `id` (this page load, or the run it follows). */
export const reanalyseAskedHere = (id: number): boolean =>
  asked.has(id) || (useReanalyseRunStore.getState().run?.ids.includes(id) ?? false);

export const useReanalyseRunStore = create<ReanalyseRunStore>((set, get) => ({
  run: readStored(),
  finished: false,
  track: (ids, clickKey) => {
    if (ids.length === 0) return;
    // ⛔ Hide holds for the whole split run: without this, the next batch of the same click
    // started a NEW run with only the later batches (a wrong total, a new pace).
    if (clickKey !== undefined && hidden.has(clickKey)) return;
    const { run, finished } = get();
    // ⛔ A later batch of a click the run already follows joins it, even when a check between the
    // two batches saw nothing pending (finished): otherwise it started a NEW run with only the later
    // batches — a wrong total, a new pace.
    const joins = run !== null && (!finished || (clickKey !== undefined && followed.has(clickKey)));
    if (!joins) followed.clear();
    if (clickKey !== undefined) followed.add(clickKey);
    const keep: ReanalyseRun = joins ? run : { ids: [], startedAt: Date.now(), samples: [] };
    const next: ReanalyseRun = {
      ids: [...new Set([...keep.ids, ...ids])].slice(-MAX_TRACKED),
      startedAt: keep.startedAt,
      samples: keep.samples,
    };
    store(next);
    set({ run: next, finished: false });
  },
  addSample: (sample) => {
    const { run, finished } = get();
    if (!run) return;
    // The SAME ids array: the panel's check is keyed on it, and a sample must not trigger a check.
    const next: ReanalyseRun = { ...run, samples: keepSamples([...run.samples, sample]) };
    if (!finished) store(next);
    set({ run: next });
  },
  finish: () => {
    store(null);
    set({ finished: true });
  },
  dismiss: () => {
    for (const key of followed) hidden.add(key);
    followed.clear();
    store(null);
    set({ run: null, finished: false });
  },
  reloadForTests: () => set({ run: readStored(), finished: false }),
}));

// Another workspace or person in this tab (a switch without a reload, a sign-out from the menu):
// the run is not theirs.
onIdentitySwitch(() => {
  followed.clear();
  hidden.clear();
  asked.clear();
  removeStored();
  useReanalyseRunStore.setState({ run: null, finished: false });
});
