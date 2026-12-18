/**
 * A bulk Reanalyse over more than the server's cap (100 threads a request), split by the app
 * (owner decision 2026-12-18): one click, batches of 100 sent ONE AFTER ANOTHER, one progress
 * panel, and every batch that fails reported — never a silent gap.
 *
 * Only Reanalyse is split. Every other action keeps the server's 100 cap: a selection over it is
 * refused by the preview, so the bar does not offer those actions.
 */
import type { BulkAction, BulkPreview, BulkResult } from '@/lib/bulkActions';
import { getApiErrorMessage } from '@/lib/errorMessages';
import type { ApiResponse } from '@/types';
import { bulkService, type BulkRunOptions } from './bulk.service';

/** The server's cap per bulk request (BE `BULK_MAX_IDS`). */
export const BULK_BATCH_SIZE = 100;
/** The actions the app splits into batches. */
export const BATCHED_ACTIONS: ReadonlySet<BulkAction> = new Set<BulkAction>(['reanalyse']);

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
 * action we cannot describe for every thread is one we must not offer.
 */
export const previewSelection = async (
  action: BulkAction,
  ids: number[]
): Promise<ApiResponse<BulkPreview>> => {
  if (!isBatched(action, ids)) return bulkService.preview(action, ids);
  const merged: BulkPreview = { action, eligible: [], refused: [], alsoInTicket: [] };
  for (const batch of toBatches(ids)) {
    const response = await bulkService.preview(action, batch);
    if (!response.success || !response.data) return { success: false };
    merged.eligible.push(...response.data.eligible);
    merged.refused.push(...response.data.refused);
    merged.alsoInTicket?.push(...(response.data.alsoInTicket ?? []));
  }
  return { success: true, data: merged };
};

/** A batch the server did not run (refused the request, answered nothing, or the request failed). */
export type BatchFailure = { batch: number; of: number; ids: number[]; error: string };

const errorText = (err: unknown): string =>
  getApiErrorMessage(err) ?? (err instanceof Error && err.message ? err.message : 'request failed');

/**
 * Run a split action: batch after batch, never two at once. `onBatchApplied` gets each batch's
 * applied ids as soon as it answers (the progress panel starts with the first batch). A failed
 * batch does not stop the rest; its ids are counted as failed in the merged result, so the result
 * screen counts them, and it is listed in `batchFailures`.
 */
export const runInBatches = async (
  action: BulkAction,
  ids: number[],
  options: BulkRunOptions | undefined,
  onBatchApplied: (applied: number[]) => void
): Promise<{ result: BulkResult; batchFailures: BatchFailure[] }> => {
  const batches = toBatches(ids);
  const result: BulkResult = { action, applied: [], refused: [], failed: [] };
  const batchFailures: BatchFailure[] = [];
  for (const [index, batch] of batches.entries()) {
    const label = `batch ${index + 1} of ${batches.length}`;
    let error: string | null = null;
    try {
      const response = await bulkService.run(action, batch, options);
      if (!response.success) error = response.message ?? response.error ?? 'the server refused it';
      else if (!response.data) error = 'the server returned nothing to report';
      else {
        result.applied.push(...response.data.applied);
        result.refused.push(...response.data.refused);
        result.failed.push(...response.data.failed);
        onBatchApplied(response.data.applied);
      }
    } catch (err) {
      error = errorText(err);
    }
    if (error !== null) {
      batchFailures.push({ batch: index + 1, of: batches.length, ids: batch, error });
      result.failed.push(...batch.map((id) => ({ id, error: `${label} failed: ${error}` })));
    }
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
