/**
 * The time left of a bulk Reanalyse, and the line the agent reads.
 *
 * Two sources, best first:
 * 1. The pace this run has SHOWN: threads finished between the first and the latest check, once
 *    they are at least OBSERVED_MIN_MS apart and something finished. It already includes what the
 *    queue shares with other work (other re-analyses, other workspaces) and how long each AI call
 *    takes, so it is said as "about".
 * 2. Before that, the queue's console rate (threads per minute). That is the fastest the run can
 *    go, so the estimate is a floor and is said as "at least".
 */
import type { ReanalyseProgress } from '../../services/bulk.service';
import type { ProgressSample } from '../../stores/reanalyseRunStore';

/** One check of the run (kept with the run in reanalyseRunStore, so a reload keeps the pace). */
export type { ProgressSample } from '../../stores/reanalyseRunStore';

/** Below this span, a pace read from two checks is mostly noise. */
export const OBSERVED_MIN_MS = 30_000;

export type TimeLeft = { seconds: number; basis: 'observed' | 'rate' };

export const estimateTimeLeft = (
  progress: ReanalyseProgress,
  samples: readonly ProgressSample[]
): TimeLeft => {
  const remaining = Math.max(0, progress.total - progress.done);
  if (remaining === 0) return { seconds: 0, basis: 'observed' };
  const first = samples[0];
  const last = samples[samples.length - 1];
  if (first && last && last.done > first.done && last.at - first.at >= OBSERVED_MIN_MS) {
    const perSecond = (last.done - first.done) / ((last.at - first.at) / 1000);
    return { seconds: Math.ceil(remaining / perSecond), basis: 'observed' };
  }
  return { seconds: Math.ceil((remaining / progress.ratePerMinute) * 60), basis: 'rate' };
};

/**
 * "about 3 min" / "under a minute" from the pace the run showed; "at least 2 min" / "at least
 * 45 s" from the console rate. ⛔ The rate gives a FLOOR, so it is always said as one: rounded
 * down, never "under a minute" (that would be a ceiling the rate cannot promise).
 */
export const formatTimeLeft = ({ seconds, basis }: TimeLeft): string => {
  if (basis === 'rate' && seconds < 60) return `at least ${seconds} s`;
  if (seconds < 60) return 'under a minute';
  const minutes = basis === 'rate' ? Math.floor(seconds / 60) : Math.ceil(seconds / 60);
  const span =
    minutes < 60
      ? `${minutes} min`
      : `${Math.floor(minutes / 60)} h${minutes % 60 > 0 ? ` ${minutes % 60} min` : ''}`;
  return `${basis === 'rate' ? 'at least' : 'about'} ${span}`;
};

const threads = (count: number): string => `${count} ${count === 1 ? 'thread' : 'threads'}`;

/**
 * The panel's line: "12 of 40 done · about 3 min left", or the finished sentence. A thread merged
 * away or deleted since the run counts as done and is named, so the total still adds up.
 */
export const describeReanalyseProgress = (
  progress: ReanalyseProgress,
  samples: readonly ProgressSample[]
): string => {
  const goneNote = progress.gone > 0 ? ` (${progress.gone} merged or deleted since)` : '';
  if (progress.pending === 0) {
    return `Reanalyse finished: ${threads(progress.total)}${goneNote}.`;
  }
  const left = formatTimeLeft(estimateTimeLeft(progress, samples));
  return `${progress.done} of ${progress.total} done${goneNote} · ${left} left`;
};
