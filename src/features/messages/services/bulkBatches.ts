/**
 * A bulk action over more than the server's cap (100 threads a request), split by the app (owner
 * decisions 2026-12-18: Reanalyse first, then every action whose result does not depend on the
 * whole selection at once): one click, batches of 100 sent ONE AFTER ANOTHER, and every batch that
 * fails reported — never a silent gap. A Reanalyse's batches feed one progress panel.
 *
 * Split = the same as the agent running the selection 100 at a time by hand: the server judges
 * and applies each thread on its own (bulkService.ts `applyOne`), so batches change nothing but
 * the number of requests. NOT split (NOT_SPLIT): an action that makes one thing out of the whole
 * selection. Over the cap it keeps the server's refusal, so the bar does not offer it.
 */
import {
  BULK_ACTIONS,
  type BulkAction,
  type BulkPreview,
  type BulkResult,
} from '@/lib/bulkActions';
import { getApiErrorMessage } from '@/lib/errorMessages';
import type { ApiResponse } from '@/types';
import { bulkService, type BulkRunOptions } from './bulk.service';

/** The server's cap per bulk request (BE `BULK_MAX_IDS`). */
export const BULK_BATCH_SIZE = 100;
/**
 * The actions the app never splits, and why. `create_ticket` makes ONE ticket from the whole
 * selection (the first thread creates it, the others join it); batches would make one ticket per
 * batch, and the bulk endpoint cannot add threads to a ticket an earlier request made.
 */
export const NOT_SPLIT: Readonly<Partial<Record<BulkAction, string>>> = {
  create_ticket: 'one ticket for the whole selection; batches would make one ticket per batch',
};
/** The actions the app splits into batches: every action not in NOT_SPLIT. */
export const BATCHED_ACTIONS: ReadonlySet<BulkAction> = new Set<BulkAction>(
  BULK_ACTIONS.filter((action) => NOT_SPLIT[action] === undefined)
);

export const isBatched = (action: BulkAction, ids: readonly number[]): boolean =>
  BATCHED_ACTIONS.has(action) && ids.length > BULK_BATCH_SIZE;

/** `ids` in order, in slices of `size`. */
export const toBatches = (ids: readonly number[], size = BULK_BATCH_SIZE): number[][] => {
  const batches: number[][] = [];
  for (let start = 0; start < ids.length; start += size)
    batches.push(ids.slice(start, start + size));
  return batches;
};

/**
 * The preview for a selection: one request, or for a split action one per batch, one after
 * another, merged. Any batch the server does not answer makes the whole preview unanswered — an
 * action we cannot describe for every thread is one we must not offer. An action that is not split
 * is not asked about a selection over the cap at all: the server refuses it (400), so the request
 * would only cost a round trip. `stillWanted` is asked before each batch: once the selection has
 * changed, the rest of an old preview is not sent.
 */
export const previewSelection = async (
  action: BulkAction,
  ids: number[],
  stillWanted: () => boolean = () => true
): Promise<ApiResponse<BulkPreview>> => {
  if (ids.length > BULK_BATCH_SIZE && !BATCHED_ACTIONS.has(action)) return { success: false };
  if (!isBatched(action, ids)) return bulkService.preview(action, ids);
  const merged: BulkPreview = { action, eligible: [], refused: [], alsoInTicket: [] };
  for (const batch of toBatches(ids)) {
    if (!stillWanted()) return { success: false };
    const response = await bulkService.preview(action, batch);
    if (!response.success || !response.data) return { success: false };
    merged.eligible.push(...response.data.eligible);
    merged.refused.push(...response.data.refused);
    merged.alsoInTicket?.push(...(response.data.alsoInTicket ?? []));
  }
  return { success: true, data: merged };
};

/**
 * A batch about to be sent: its number, how many threads have had their answer (`done`), and how
 * many are in later batches (`unsent`: never sent if the page goes away now).
 */
export type BatchStep = { batch: number; of: number; done: number; total: number; unsent: number };

/**
 * How long one bulk request (a batch, or a run of 100 or fewer) may take before the app stops
 * waiting. Without it a request that never answers kept the confirm dialog up for good: the dialog
 * ignores Esc and Cancel while a run works, and the api-client sets no timeout of its own.
 *
 * Why 3 min: there is no measured time for the slowest action over 100 threads (the server
 * applies them one after another; a bulk resolve on a busy database was seen to take minutes for
 * 60). A proxy in front usually answers first: this repo's nginx.conf sets no
 * proxy_read_timeout for /api, so nginx's default of 60 s applies there. 3 min is three times that,
 * so the app does not cut a request a proxy would still let finish. A timed-out batch may still
 * finish on the server; it is reported as failed and stays selected, and a retry is safe: every
 * action refuses a thread that is already done ("already resolved", "already assigned to that
 * person", …).
 */
export const BULK_REQUEST_TIMEOUT_MS = 180_000;

/** The words for a request the app stopped waiting for. */
export const TIMED_OUT_TEXT = 'timed out after 3 min';

/** An error that says the request was stopped by BULK_REQUEST_TIMEOUT_MS. */
export class BulkRequestTimedOut extends Error {
  constructor() {
    super(TIMED_OUT_TEXT);
    this.name = 'BulkRequestTimedOut';
  }
}

/** One bulk request, stopped (aborted) after BULK_REQUEST_TIMEOUT_MS with `BulkRequestTimedOut`. */
export const runWithTimeout = async (
  action: BulkAction,
  ids: number[],
  options: BulkRunOptions | undefined,
  runId: string | undefined
): ReturnType<typeof bulkService.run> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), BULK_REQUEST_TIMEOUT_MS);
  try {
    return await bulkService.run(action, ids, options, runId, controller.signal);
  } catch (err) {
    if (controller.signal.aborted) throw new BulkRequestTimedOut();
    throw err;
  } finally {
    clearTimeout(timer);
  }
};

/** A batch the server did not run (refused the request, answered nothing, or the request failed). */
export type BatchFailure = { batch: number; of: number; ids: number[]; error: string };

const errorText = (err: unknown): string =>
  err instanceof BulkRequestTimedOut
    ? TIMED_OUT_TEXT
    : (getApiErrorMessage(err) ??
      (err instanceof Error && err.message ? err.message : 'request failed'));

/**
 * Run a split action: batch after batch, never two at once (the server applies each thread in
 * order, and several actions touch rows another thread of the run may touch, e.g. resolve's
 * sibling sweep). `onBatchStart` is told before each batch is sent (the dialog's "Batch 2 of 3");
 * `onBatchApplied` gets each batch's applied ids as soon as it answers (a Reanalyse's progress
 * panel starts with the first batch). A failed batch does not stop the rest; its ids are counted as failed in the merged result, so the result
 * screen counts them, and it is listed in `batchFailures`.
 */
export const runInBatches = async (
  action: BulkAction,
  ids: number[],
  options: BulkRunOptions | undefined,
  /** The run's id (`newBulkRunId`), sent with every batch so the server sees one run. */
  runId: string | undefined,
  hooks: {
    onBatchApplied?: (applied: number[]) => void;
    onBatchStart?: (step: BatchStep) => void;
  } = {}
): Promise<{ result: BulkResult; batchFailures: BatchFailure[] }> => {
  const batches = toBatches(ids);
  const result: BulkResult = { action, applied: [], refused: [], failed: [] };
  const batchFailures: BatchFailure[] = [];
  let done = 0;
  for (const [index, batch] of batches.entries()) {
    const label = `batch ${index + 1} of ${batches.length}`;
    hooks.onBatchStart?.({
      batch: index + 1,
      of: batches.length,
      done,
      total: ids.length,
      unsent: ids.length - done - batch.length,
    });
    let error: string | null = null;
    try {
      // Stopped after 3 min: the batch then fails as "timed out" and the run goes on.
      const response = await runWithTimeout(action, batch, options, runId);
      if (!response.success) error = response.message ?? response.error ?? 'the server refused it';
      else if (!response.data) error = 'the server returned nothing to report';
      else {
        result.applied.push(...response.data.applied);
        result.refused.push(...response.data.refused);
        result.failed.push(...response.data.failed);
        // `resolve_kb`: the capture jobs queued, added up over the batches.
        if (response.data.kbJobsQueued !== undefined)
          result.kbJobsQueued = (result.kbJobsQueued ?? 0) + response.data.kbJobsQueued;
        hooks.onBatchApplied?.(response.data.applied);
      }
    } catch (err) {
      error = errorText(err);
    }
    if (error !== null) {
      batchFailures.push({ batch: index + 1, of: batches.length, ids: batch, error });
      result.failed.push(...batch.map((id) => ({ id, error: `${label} failed: ${error}` })));
    }
    done += batch.length;
  }
  return { result, batchFailures };
};

/** The words for the batches that failed: how many, how many threads, and each reason (first 3). */
export const describeBatchFailures = (failures: readonly BatchFailure[]): string => {
  const threads = failures.reduce((sum, failure) => sum + failure.ids.length, 0);
  const of = failures[0]?.of ?? 0;
  const shown = failures
    .slice(0, 3)
    .map((failure) => `batch ${failure.batch}: ${failure.error}`)
    .join('; ');
  const more = failures.length > 3 ? `; and ${failures.length - 3} more` : '';
  return `${failures.length} of ${of} batches failed (${threads} threads, still selected): ${shown}${more}.`;
};
