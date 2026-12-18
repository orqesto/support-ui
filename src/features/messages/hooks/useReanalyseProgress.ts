import { useEffect, useState } from 'react';
import { bulkService, type ReanalyseProgress } from '../services/bulk.service';
import { useReanalyseRunStore, type ProgressSample } from '../stores/reanalyseRunStore';

/** How often the run is checked while threads are still pending. */
export const REANALYSE_POLL_MS = 10_000;
/** After this many failed checks in a row the panel says it cannot check, and stops. */
export const REANALYSE_MAX_FAILURES = 3;
/** A check that has not answered by then is stopped and counts as a failed check. */
export const REANALYSE_CHECK_TIMEOUT_MS = 30_000;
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
 * `POST /api/messages/bulk/reanalyse-progress` at once, then 10 s after each answer (one check at
 * a time, stopped after 30 s) until nothing is pending,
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

  // A new run (or none): the answers of the previous one no longer apply. Its pace (the samples)
  // lives with the run in the store, so a new run starts with none and a reload keeps them.
  const startedAt = run?.startedAt;
  useEffect(() => {
    setProgress(null);
    setFailures(0);
  }, [startedAt]);

  // ⛔ One check at a time: the next one is scheduled from the ANSWER of the last (or its
  // timeout), never on a fixed clock. A check slower than the poll (a busy database, a run of
  // 5,000 ids = 5 slices) used to be thrown away by the next tick every time — the panel never
  // showed a count — while another check was sent every 10 s. New ids (a later batch) stop the
  // check in flight (AbortSignal: no further slice is sent) and check at once.
  const ids = run?.ids;
  useEffect(() => {
    if (!ids || ids.length === 0) return undefined;
    let stopped = false;
    let next: ReturnType<typeof setTimeout> | undefined;
    let inFlight: AbortController | null = null;
    let failedInRow = 0;
    const check = () => {
      const controller = new AbortController();
      inFlight = controller;
      const timeout = setTimeout(() => controller.abort(), REANALYSE_CHECK_TIMEOUT_MS);
      const again = () => {
        if (!stopped) next = setTimeout(check, REANALYSE_POLL_MS);
      };
      bulkService
        .reanalyseProgress(ids, controller.signal)
        .then((answer) => {
          if (stopped) return;
          if (answer === 'unsupported') {
            dismiss();
            return;
          }
          failedInRow = 0;
          setFailures(0);
          setProgress(answer);
          addSample({ at: Date.now(), done: answer.done });
          if (answer.pending === 0) finish();
          else again();
        })
        .catch(() => {
          if (stopped) return;
          failedInRow += 1;
          setFailures((current) => current + 1);
          if (failedInRow < REANALYSE_MAX_FAILURES) again();
        })
        .finally(() => clearTimeout(timeout));
    };
    check();
    return () => {
      stopped = true;
      clearTimeout(next);
      inFlight?.abort();
    };
  }, [ids, dismiss, finish, addSample]);

  const failed = failures >= REANALYSE_MAX_FAILURES;
  return { progress, samples: run?.samples ?? NO_SAMPLES, failed, active: run !== null, dismiss };
};
