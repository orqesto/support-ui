import { useCallback, useEffect, useRef, useState } from 'react';
import { useVisiblePolling } from '@/hooks/useVisiblePolling';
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
 * `POST /api/messages/bulk/reanalyse-progress` at once, then every 10 s while the tab is in use
 * (one check at a time: a beat while one is in flight is skipped; stopped after 30 s) until
 * nothing is pending,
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
  const finished = useReanalyseRunStore((state) => state.finished);
  const [progress, setProgress] = useState<ReanalyseProgress | null>(null);
  const [failures, setFailures] = useState(0);
  // The check in flight (at most one), and the failed checks in a row.
  const inFlight = useRef<AbortController | null>(null);
  const failedInRow = useRef(0);

  // A new run (or none): the answers of the previous one no longer apply. Its pace (the samples)
  // lives with the run in the store, so a new run starts with none and a reload keeps them.
  const startedAt = run?.startedAt;
  useEffect(() => {
    setProgress(null);
    setFailures(0);
    failedInRow.current = 0;
  }, [startedAt]);

  // ⛔ One check at a time. The poll is the app's gated poller (useVisiblePolling: paused while
  // the tab is hidden or idle, run once more when it comes back); a beat while a check is still
  // in flight is skipped. A check slower than the poll (a busy database, a run of 5,000 ids = 5
  // slices) used to be thrown away by the next beat every time — the panel never showed a count —
  // while another check was sent every 10 s. A check is stopped after 30 s (a failed check). New
  // ids (a later batch) stop the check in flight (AbortSignal: no further slice is sent) and check
  // at once.
  const ids = run?.ids;
  useEffect(
    () => () => {
      const superseded = inFlight.current;
      inFlight.current = null;
      superseded?.abort();
    },
    [ids]
  );
  const check = useCallback(() => {
    if (!ids || ids.length === 0 || inFlight.current) return;
    const controller = new AbortController();
    inFlight.current = controller;
    const timeout = setTimeout(() => controller.abort(), REANALYSE_CHECK_TIMEOUT_MS);
    // Only the check in flight may change the panel: a superseded one is dropped.
    const current = () => inFlight.current === controller;
    bulkService
      .reanalyseProgress(ids, controller.signal)
      .then((answer) => {
        if (!current()) return;
        if (answer === 'unsupported') {
          dismiss();
          return;
        }
        failedInRow.current = 0;
        setFailures(0);
        setProgress(answer);
        addSample({ at: Date.now(), done: answer.done });
        if (answer.pending === 0) finish();
      })
      .catch(() => {
        if (!current()) return;
        failedInRow.current += 1;
        setFailures(failedInRow.current);
      })
      .finally(() => {
        clearTimeout(timeout);
        if (current()) inFlight.current = null;
      });
  }, [ids, dismiss, finish, addSample]);

  const failed = failures >= REANALYSE_MAX_FAILURES;
  useVisiblePolling(
    check,
    Boolean(ids && ids.length > 0) && !finished && !failed,
    REANALYSE_POLL_MS
  );
  return { progress, samples: run?.samples ?? NO_SAMPLES, failed, active: run !== null, dismiss };
};
