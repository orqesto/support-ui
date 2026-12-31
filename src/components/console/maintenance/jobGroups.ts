/**
 * Console → Maintenance, Background jobs: the jobs grouped by what they are for (2026-12-30; they
 * were grouped by schedule, 47 rows in three lists). The backend sends the jobs; the grouping is
 * the page's. A job this file does not name lands in "Other", which is always open, so a job a
 * newer backend adds is never hidden.
 */

export interface JobGroup {
  id: string;
  title: string;
  about: string;
  /** Shown open even when every job in it is on and its last run was fine. */
  alwaysOpen?: boolean;
  /** Its jobs are off until someone switches one on: off is not counted as a state to look at. */
  offIsNormal?: boolean;
  /** Its jobs end: one whose newest run says "done" is shown in the group's one "Finished" line. */
  finishes?: boolean;
  jobs: readonly string[];
}

export const JOB_GROUPS: readonly JobGroup[] = [
  {
    id: 'retention',
    title: 'Trials and retention',
    about: 'These end trials, suspend workspaces and delete data under the no-plan rules.',
    alwaysOpen: true,
    jobs: ['trialsAndRetention', 'stampRetentionDeadlines'],
  },
  {
    id: 'mail',
    title: 'Threads and mail',
    about: 'Keep threads, sends, SLA alerts and imports moving.',
    jobs: [
      'holdRecheckSweep',
      'staleSendingSweep',
      'slaBreachMonitoring',
      'parkedMessageSweep',
      'deferredCatchupSweep',
      'lostJobSweep',
      'spamLogLinkSweep',
      'zendeskImports',
      'importProgressSampler',
    ],
  },
  {
    id: 'knowledge',
    title: 'Knowledge and AI',
    about: 'Knowledge-base upkeep, learning and AI provider checks.',
    jobs: [
      'categoryLanguageVariants',
      'aiProviderRecoverySweep',
      'aiProviderAudit',
      'confluenceSync',
      'learningAnalyzerScan',
      'kbConsolidationScan',
      'kbSuggestionExpiry',
      'staleDocumentScan',
      'kbRejectPurge',
      'kbStaleCleanup',
      'kbTextSearchLanguage',
    ],
  },
  {
    id: 'cleanup',
    title: 'Cleanup, billing and accounts',
    about: 'Remove what is no longer needed, and the daily billing and account checks.',
    jobs: [
      'cleanupSchedule',
      'workspaceFilePurges',
      'deletedNoteFiles',
      'slackPostRetention',
      'emailStaleCleanup',
      'abandonedSignupCleanup',
      'billingAnomalyScan',
      'staleScimGroupSweep',
      'speedToLeadDigest',
      'reconcileRoutingEvents',
      'reconcileSeedingOrgs',
      'seedRuleLibrary',
      'reconcileStorageMigrations',
    ],
  },
  {
    id: 'one-time',
    title: 'One-time work',
    about:
      'Fills and repairs for data stored by older versions. Each stops by itself once every workspace is done.',
    finishes: true,
    jobs: [
      'retiredRepairs',
      'acknowledgmentTurnRepair',
      'personTurnRepair',
      'contentWordsSweep',
      'performanceIndexes',
      'rfc822BackfillSweep',
      'addressHeadersSweep',
      'threadSignalBackfill',
      'signalsBackfill',
      'webhookRoutesBackfill',
      'repairTeamPrefixes',
    ],
  },
  {
    id: 'diagnostics',
    title: 'Diagnostics',
    about: 'Off unless someone is investigating.',
    offIsNormal: true,
    jobs: ['dbActivityRecorder'],
  },
];

export const OTHER_GROUP: JobGroup = {
  id: 'other',
  title: 'Other',
  about: 'Jobs this page has no group for yet.',
  alwaysOpen: true,
  jobs: [],
};

interface JobLike {
  id: string;
  enabled: boolean;
  lastRun?: { outcome?: string; progress?: Record<string, unknown> } | null;
}

/**
 * Finished: switched on, its newest run went fine and reported that nothing is left. A job with no
 * progress report, a failed, skipped or held run, or a job switched off is never counted finished.
 */
export const isFinished = (job: JobLike): boolean =>
  job.enabled && job.lastRun?.outcome === 'ok' && job.lastRun.progress?.done === true;

export interface GroupedJobs<T> {
  group: JobGroup;
  jobs: T[];
  /** In a group whose jobs end: the ones still to look at, and the finished ones. */
  active: T[];
  finished: T[];
  /** Switched off, where off is not the normal state. */
  off: number;
  failed: number;
}

/** The jobs by group. Empty groups are left out. */
export const groupJobs = <T extends JobLike>(jobs: readonly T[]): Array<GroupedJobs<T>> => {
  const named = new Set(JOB_GROUPS.flatMap((group) => group.jobs));
  return [...JOB_GROUPS, OTHER_GROUP]
    .map((group) => {
      const mine = jobs.filter((job) =>
        group.id === OTHER_GROUP.id ? !named.has(job.id) : group.jobs.includes(job.id)
      );
      // What needs a look first: failed, then switched off, then the rest in the backend's order.
      const rank = (job: T): number =>
        job.lastRun?.outcome === 'failed' ? 0 : !job.enabled && !group.offIsNormal ? 1 : 2;
      mine.sort((left, right) => rank(left) - rank(right));
      const finished = group.finishes === true ? mine.filter(isFinished) : [];
      return {
        group,
        jobs: mine,
        active: mine.filter((job) => !finished.includes(job)),
        finished,
        off: group.offIsNormal ? 0 : mine.filter((job) => !job.enabled).length,
        failed: mine.filter((job) => job.lastRun?.outcome === 'failed').length,
      };
    })
    .filter((entry) => entry.jobs.length > 0);
};
