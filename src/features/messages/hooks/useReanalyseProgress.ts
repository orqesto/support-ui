import { useEffect, useState } from 'react';
import { bulkService, type ReanalyseProgress } from '../services/bulk.service';
import { useReanalyseRunStore, type ProgressSample } from '../stores/reanalyseRunStore';

/** How often the run is checked while threads are still pending. */
export const REANALYSE_POLL_MS = 10_000;
/** After this many failed checks in a row the panel says it cannot check, and stops. */
export const REANALYSE_MAX_FAILURES = 3;
const NO_SAMPLES: ProgressSample[] = [];

export type ReanalyseProgressState = {
  /** Null while nothing is tracked, or before the first answer. */
  progress: ReanalyseProgress | null;
  samples: ProgressSample[];
  /** True once checks failed REANALYSE_MAX_FAILURES times in a row (checking stopped). */
  failed: boolean;
  /** Whether a run is followed (the panel shows). */
  active: boolean;
  /** Hide the panel and stop checking. */
  dismiss: () => void;
};

/**
 * The progress of the bulk Reanalyse run this tab follows (reanalyseRunStore): checks
 * `POST /api/messages/bulk/reanalyse-progress` at once and every 10 s until nothing is pending,
 * keeps each answer as a sample for the time-left estimate (in the store, so a reload of the tab
 * keeps the pace; a run that finished while the page was closed reads as finished on the first
 * check), and stops for good on a server
 * without the route (the panel then goes away).
 */
export const useReanalyseProgress = (): ReanalyseProgressState => {
  const run = useReanalyseRunStore((state) => state.run);
  const finish = useReanalyseRunStore((state) => state.finish);
  const dismiss = useReanalyseRunStore((state) => state.dismiss);
  const addSample = useReanalyseRunStore((state) => state.addSample);
  const [progress, setProgress] = useState<ReanalyseProgress | null>(null);
  const [failures, setFailures] = useState(0);
  // Bumped to check again; new ids check at once.
  const [tick, setTick] = useState(0);

  // A new run (or none): the answers of the previous one no longer apply. Its pace (the samples)
  // lives with the run in the store, so a new run starts with none and a reload keeps them.
  const startedAt = run?.startedAt;
  useEffect(() => {
    setProgress(null);
    setFailures(0);
  }, [startedAt]);

  const ids = run?.ids;
  useEffect(() => {
    if (!ids || ids.length === 0) return undefined;
    let cancelled = false;
    bulkService
      .reanalyseProgress(ids)
      .then((answer) => {
        if (cancelled) return;
        if (answer === 'unsupported') {
          dismiss();
          return;
        }
        setFailures(0);
        setProgress(answer);
        addSample({ at: Date.now(), done: answer.done });
        if (answer.pending === 0) finish();
      })
      .catch(() => {
        if (!cancelled) setFailures((current) => current + 1);
      });
    return () => {
      cancelled = true;
    };
  }, [ids, tick, dismiss, finish, addSample]);

  const pending = progress?.pending ?? 1;
  const failed = failures >= REANALYSE_MAX_FAILURES;
  useEffect(() => {
    if (!ids || pending === 0 || failed) return undefined;
    const timer = setTimeout(() => setTick((current) => current + 1), REANALYSE_POLL_MS);
    return () => clearTimeout(timer);
  }, [ids, pending, failed, tick, failures]);

  return { progress, samples: run?.samples ?? NO_SAMPLES, failed, active: run !== null, dismiss };
};
