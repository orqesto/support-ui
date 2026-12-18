/**
 * The split bulk run this tab is sending right now (bulkBatches.ts `runInBatches`): which action,
 * which batch, and how many threads have had their answer. The confirm dialog shows it while the
 * run works ("Batch 2 of 3 · 100 of 250 threads done"), so a long run is not a bare "Working…".
 */
import { create } from 'zustand';
import type { BulkAction } from '@/lib/bulkActions';

export type BulkBatchProgress = {
  action: BulkAction;
  /** The batch being sent, from 1. */
  batch: number;
  of: number;
  /** Threads whose batch has answered (applied, refused or failed). */
  done: number;
  total: number;
};

interface BulkBatchRunStore {
  progress: BulkBatchProgress | null;
  /** Batch `batch` of `of` is being sent; `done` threads have had their answer so far. */
  sending: (progress: BulkBatchProgress) => void;
  /** The run is over (every batch answered, or it stopped). */
  end: () => void;
}

export const useBulkBatchRunStore = create<BulkBatchRunStore>((set) => ({
  progress: null,
  sending: (progress) => set({ progress }),
  end: () => set({ progress: null }),
}));
