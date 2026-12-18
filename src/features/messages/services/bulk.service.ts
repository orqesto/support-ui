/**
 * The two bulk endpoints.
 *
 * ⛔ Deliberately NOT in `message.service.ts`. That file opens with a standing instruction not
 * to add another endpoint to it without first splitting it by domain — it is already past its
 * line cap. Adding two more would be exactly the silent ignoring that note asks for. This is
 * the first of those domain files: thread actions over a SELECTION.
 */
import { isAxiosError } from 'axios';
import type { BulkAction, BulkPreview, BulkResult } from '@/lib/bulkActions';
import { apiClient } from '@/lib/api-client';
import { isRecord } from '@/lib/isRecord';
import type { ApiResponse } from '@/types';

/** How far a bulk Reanalyse has got: counts over the ids the run queued. */
export type ReanalyseProgress = {
  total: number;
  /** Finished, including `gone`. */
  done: number;
  /** Still queued or running. */
  pending: number;
  /** Of `done`: merged away or deleted since the run. */
  gone: number;
  /** The queue's per-minute rate set in the console — the fastest the run can go. */
  ratePerMinute: number;
};

const count = (value: unknown): number | null =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null;

/** The answer as `ReanalyseProgress`, or null for any other shape (never guessed at). */
export const normalizeReanalyseProgress = (raw: unknown): ReanalyseProgress | null => {
  if (!isRecord(raw)) return null;
  const total = count(raw.total);
  const done = count(raw.done);
  const pending = count(raw.pending);
  const gone = count(raw.gone);
  const ratePerMinute = count(raw.ratePerMinute);
  if (total === null || done === null || pending === null || gone === null) return null;
  if (ratePerMinute === null || ratePerMinute === 0) return null;
  return { total, done, pending, gone, ratePerMinute };
};

export type BulkRunOptions = {
  /** `assign` — null clears the assignee. */
  assigneeId?: number | null;
  /** `spam` — whether this run also teaches the spam filter. */
  trainFilter?: boolean;
  /** `create_ticket` — the ticket's name, which the agent must choose. */
  title?: string;
  description?: string;
};

export const bulkService = {
  /**
   * What a run WOULD do. The action bar is built from this rather than from any rule in the
   * browser: the eligibility rules live on the server, and a copy here would drift — the button
   * would stay enabled while the server refused.
   */
  preview: async (action: BulkAction, ids: number[]) => {
    const response = await apiClient.post<ApiResponse<BulkPreview>>('/api/messages/bulk/preview', {
      action,
      ids,
    });
    return response.data;
  },

  /**
   * Run it. The response accounts for every submitted id — `applied`, `refused` with a reason,
   * or `failed` — so the result screen can never say "done" about a thread that was not touched.
   */
  run: async (action: BulkAction, ids: number[], options?: BulkRunOptions) => {
    const response = await apiClient.post<ApiResponse<BulkResult>>('/api/messages/bulk', {
      action,
      ids,
      options,
    });
    return response.data;
  },

  /**
   * How many of a bulk Reanalyse's threads have finished. `'unsupported'` when the server does not
   * have the route yet (404 — the app can ship before the backend) or answers another shape: the
   * app then shows no progress rather than a wrong one.
   */
  reanalyseProgress: async (ids: number[]): Promise<ReanalyseProgress | 'unsupported'> => {
    try {
      const response = await apiClient.post<ApiResponse<unknown>>(
        '/api/messages/bulk/reanalyse-progress',
        { ids }
      );
      return normalizeReanalyseProgress(response.data?.data) ?? 'unsupported';
    } catch (error) {
      if (isAxiosError(error) && error.response?.status === 404) return 'unsupported';
      throw error;
    }
  },
};
