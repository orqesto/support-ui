/**
 * The knowledge-base lines the app shell shows (processing panel, retry of owed work). A leaf of its
 * own so every page does not download the whole history-range dialog's wording (kbRangeCopy).
 */
export const num = (value: number): string => value.toLocaleString();
export const plural = (count: number, one: string, many: string): string =>
  `${num(count)} ${count === 1 ? one : many}`;

export const AI_REASON_WORDS: Record<string, string> = {
  provider_quota: 'the AI provider says its quota is used up',
  rate_limited: "this workspace's hourly AI allowance is used up",
  settings_unreadable: "this workspace's AI settings could not be read",
  plan_inactive: 'this workspace has no active plan',
};

/** Words for a reason code; null for an absent or unknown one (never the code itself). */
export const aiReasonWords = (reason: string | null | undefined): string | null =>
  (reason && AI_REASON_WORDS[reason]) || null;

export const becauseAi = (reason: string | null | undefined): string => {
  const words = aiReasonWords(reason);
  return words ? ` (${words})` : '';
};

export const runStoppedLine = (
  run: {
    stoppedBy?: string | null;
    aiSkipped?: number;
    aiReason?: string;
    retry?: 'automatic' | 're_mine';
  },
  laterKbRun = false
): string | null => {
  // A later KB run of the mailbox followed: no promise about what comes next is still true.
  if (laterKbRun && (run.stoppedBy === 'kb_full' || run.stoppedBy === 'ai_unavailable')) {
    const what =
      run.stoppedBy === 'kb_full'
        ? 'the knowledge base was full (plan limit)'
        : `AI was unavailable${becauseAi(run.aiReason)}`;
    return `Stopped: ${what}; a later KB run of this mailbox has been recorded since.`;
  }
  if (run.stoppedBy === 'kb_full') {
    return 'Stopped: the knowledge base is full (plan limit). The remaining threads are mined when there is room — remove KB items or raise the plan, then press Re-mine.';
  }
  if (run.stoppedBy === 'ai_unavailable') {
    const skipped =
      typeof run.aiSkipped === 'number' && run.aiSkipped > 0
        ? ` ${plural(run.aiSkipped, 'thread was', 'threads were')} not reached.`
        : '';
    const tail =
      run.retry === 'automatic'
        ? 'will be retried automatically.'
        : 'will be mined by the next Re-mine.';
    return `Stopped: AI was unavailable${becauseAi(run.aiReason)}.${skipped} Threads not yet mined stay unmined and ${tail}`;
  }
  return null;
};

export const kbFullHoldLine = (owedThreads: number): string =>
  `Waiting for room: the knowledge base is full — ${plural(owedThreads, 'thread waits', 'threads wait')} to be mined.`;

export const kbFullHeldLine = (runs: number): string =>
  `${plural(runs, 'run is', 'runs are')} waiting for room in the knowledge base.`;

/**
 * Retry-owed queued nothing for the knowledge-base part because the KB is full (`kbFull` > 0) or AI
 * is refused (`aiUnavailable` is the reason, or null when unreadable). Null when neither applies.
 */
export const retryOwedWithheldLine = (opts: {
  kbFull?: number;
  aiUnavailable?: string | null;
  /** The plan before confirming: nothing has been queued yet, so "will be", not "was". */
  dryRun?: boolean;
}): string | null => {
  // Scoped to the knowledge-base part: decisions and search-index retries still run beside it.
  const nothing = opts.dryRun
    ? 'No knowledge-base work will be queued'
    : 'No knowledge-base work was queued';
  if (opts.kbFull && opts.kbFull > 0) {
    return `${nothing}: the knowledge base is full. Make room, then retry.`;
  }
  if (opts.aiUnavailable !== undefined) {
    return `${nothing}: AI is unavailable${becauseAi(opts.aiUnavailable)}. Try again when it is back.`;
  }
  return null;
};
