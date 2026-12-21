/**
 * The threads merged away in this tab. A merge deletes the thread it takes away, so every read of
 * it answers 404 "Thread not found" (only GET by id redirects to the one it went into). A panel
 * still showing it reads nothing more: the merge's own `conversation:updated` names it, and the
 * open thread's re-read fired 500 ms later if the next thread was not on screen yet. A thread
 * leaves the list when it is its own again: an unmerge here, a merge here that keeps it, or any
 * read by id that answers with this thread itself (messageLists.api getById; for a merged-away
 * thread that read answers with the one it went into). So an unmerge in another tab or by a
 * colleague does not leave this tab's panel unread until a reload (review of #1117).
 */
const mergedAway = new Set<number>();
/** Counts the marks, so a read can tell whether a merge marked a thread while it was out. */
let marks = 0;

export const markMergedAway = (ids: readonly number[]): void => {
  marks += 1;
  for (const id of ids) mergedAway.add(id);
};

/** Taken when a read by id is sent; give it back to `markRestoredByRead` with the answer. */
export const markCount = (): number => marks;

/**
 * A read by id answered with this thread itself. Only a read sent AFTER the last mark proves it:
 * one sent before a merge can answer with the thread after the merge marked it (review of #1117).
 */
export const markRestoredByRead = (id: number, sentAt: number): void => {
  if (sentAt === marks) mergedAway.delete(id);
};

export const markRestored = (id: number): void => {
  mergedAway.delete(id);
};

export const wasMergedAway = (id: number): boolean => mergedAway.has(id);
