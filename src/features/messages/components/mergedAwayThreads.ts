/**
 * The threads merged away in this tab. A merge deletes the thread it takes away, so every read of
 * it answers 404 "Thread not found" (only GET by id redirects to the one it went into). A panel
 * still showing it reads nothing more: the merge's own `conversation:updated` names it, and the
 * open thread's re-read fired 500 ms later if the next thread was not on screen yet. An unmerge
 * brings the thread back, so it leaves the list.
 */
const mergedAway = new Set<number>();

export const markMergedAway = (ids: readonly number[]): void => {
  for (const id of ids) mergedAway.add(id);
};

export const markRestored = (id: number): void => {
  mergedAway.delete(id);
};

export const wasMergedAway = (id: number): boolean => mergedAway.has(id);
