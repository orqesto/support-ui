/**
 * The console fields of `queue.ai_rates` (Platform Defaults → Mail import → AI queues), apart so
 * platformSettings.service.ts stays under its line cap.
 * - reanalysePerMinute: threads re-analysed per minute by the ai-reanalyze queue — a bulk
 *   Reanalyse, the re-analysis after an AI team move, the tracking-page and token-limit catch-ups;
 *   NOT a one-thread Reanalyse, which runs at once (1-300, default 10).
 * - heldPickPerMinute: team + category picks per minute for mail held in Needs Routing (10-600,
 *   default 60).
 * - reanalyseParallelJobs / heldPickParallelJobs: how many jobs of each run at once (1-10,
 *   defaults 2 and 3). Real speed = min(rate, parallel jobs × AI calls a minute per job).
 */
export const AI_QUEUE_RATE_KEYS = [
  'reanalysePerMinute',
  'heldPickPerMinute',
  'reanalyseParallelJobs',
  'heldPickParallelJobs',
] as const;
