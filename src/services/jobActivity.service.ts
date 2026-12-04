import { apiClient } from '@/lib/api-client';
import { isRouteAbsent } from '@/lib/apiError';
import { isRecord } from '@/lib/isRecord';
import type { MaintenanceJobSchedule } from '@/services/maintenance.service';
import type { ApiResponse } from '@/types';

/**
 * Console → Maintenance → background job activity (`GET /api/admin/maintenance/job-activity`,
 * global admin). A number the server does not give is `null` ("not known"), never 0.
 */

export type JobMode = 'gated' | 'window' | 'backlog' | 'periodic' | 'daily' | 'startup';
const MODES: readonly string[] = ['gated', 'window', 'backlog', 'periodic', 'daily', 'startup'];

export interface JobActivityRow {
  job: string;
  label: string;
  /** null: a mode this page does not know. */
  mode: JobMode | null;
  schedule: MaintenanceJobSchedule | null;
  partOf: string | null;
  record: 'ok' | 'none' | 'unreadable';
  lastRunAt: number | null;
  lastSkipAt: number | null;
  skips: number | null;
  failedSkips: number | null;
  lastFoundWorkAt: number | null;
  backstopFoundWork: number | null;
  backstopWorkspaces: Array<{ organizationId: number; count: number }> | null;
  backstopWorkspacesTotal: number | null;
  failedRuns: number | null;
  lastFailedRunAt: number | null;
  countingSince: number | null;
  lastOutcome: 'ok' | 'failed' | 'skipped' | null;
}

export interface JobActivityReport {
  recordsAvailable: boolean;
  recordsProblem: string | null;
  jobs: JobActivityRow[];
  unscopedWrites: {
    countingSince: number | null;
    /** null: could not be read. */
    writers: Array<{ writer: string; marks: number }> | null;
    total: number | null;
    truncated: boolean;
  } | null;
  mail: {
    statusUnreliable: number | null;
    mailboxes: Array<{
      organizationId: number;
      sourceId: number;
      flagEndsAt: number | null;
    }> | null;
    includesRemovedMailboxes: boolean;
    statusUnreliableEver: number | null;
    spamGaveUp: number | null;
    spamSweepFailed: number | null;
  } | null;
  loginCache: {
    keptLonger: boolean | null;
    since: number | null;
    reasons: Array<{ code: string; text: string; until: number | null }> | null;
    noted: Array<{ code: string; count: number }>;
  } | null;
}

const num = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;
const str = (value: unknown): string | null =>
  typeof value === 'string' && value !== '' ? value : null;
const list = <T>(value: unknown, read: (row: Record<string, unknown>) => T | null): T[] | null =>
  Array.isArray(value)
    ? value.filter(isRecord).flatMap((row) => {
        const kept = read(row);
        return kept === null ? [] : [kept];
      })
    : null;

const readSchedule = (raw: unknown): MaintenanceJobSchedule | null => {
  if (!isRecord(raw)) return null;
  if (raw.kind === 'startup') return { kind: 'startup' };
  const minutes = num(raw.minutes);
  if (raw.kind === 'interval' && minutes !== null) return { kind: 'interval', minutes };
  const hour = num(raw.hour);
  if (raw.kind !== 'daily' || hour === null) return null;
  return {
    kind: 'daily',
    hour,
    ...(num(raw.minute) !== null && { minute: num(raw.minute) as number }),
    ...(str(raw.note) !== null && { note: str(raw.note) as string }),
    ...(num(raw.weekday) !== null && { weekday: num(raw.weekday) as number }),
  };
};

const readRow = (raw: Record<string, unknown>): JobActivityRow | null => {
  const job = str(raw.job);
  if (job === null) return null;
  return {
    job,
    label: str(raw.label) ?? job,
    mode: MODES.includes(raw.mode as string) ? (raw.mode as JobMode) : null,
    schedule: readSchedule(raw.schedule),
    partOf: str(raw.partOf),
    record: raw.record === 'ok' || raw.record === 'none' ? raw.record : 'unreadable',
    lastRunAt: num(raw.lastRunAt),
    lastSkipAt: num(raw.lastSkipAt),
    skips: num(raw.skips),
    failedSkips: num(raw.failedSkips),
    lastFoundWorkAt: num(raw.lastFoundWorkAt),
    backstopFoundWork: num(raw.backstopFoundWork),
    backstopWorkspaces: list(raw.backstopWorkspaces, (row) => {
      const organizationId = num(row.organizationId);
      const count = num(row.count);
      return organizationId === null || count === null ? null : { organizationId, count };
    }),
    backstopWorkspacesTotal: num(raw.backstopWorkspacesTotal),
    failedRuns: num(raw.failedRuns),
    lastFailedRunAt: num(raw.lastFailedRunAt),
    countingSince: num(raw.countingSince),
    lastOutcome:
      raw.lastOutcome === 'ok' || raw.lastOutcome === 'failed' || raw.lastOutcome === 'skipped'
        ? raw.lastOutcome
        : null,
  };
};

export const normaliseJobActivity = (raw: unknown): JobActivityReport => {
  if (!isRecord(raw)) throw new Error('The server’s answer about the jobs could not be read.');
  const jobs = list(raw.jobs, readRow);
  // No list is not "no jobs": say it could not be read.
  if (jobs === null) throw new Error('The server’s answer about the jobs could not be read.');
  const writes = isRecord(raw.unscopedWrites) ? raw.unscopedWrites : null;
  const mail = isRecord(raw.mail) ? raw.mail : null;
  const login = isRecord(raw.loginCache) ? raw.loginCache : null;
  return {
    recordsAvailable: raw.recordsAvailable === true,
    recordsProblem: str(raw.recordsProblem),
    jobs,
    unscopedWrites: writes && {
      countingSince: num(writes.countingSince),
      writers:
        list(writes.writers, (row) => {
          const writer = str(row.writer);
          const marks = num(row.marks);
          return writer === null || marks === null ? null : { writer, marks };
        }),
      total: num(writes.total),
      truncated: writes.truncated === true,
    },
    mail: mail && {
      statusUnreliable: num(mail.statusUnreliable),
      mailboxes: list(mail.mailboxes, (row) => {
        const organizationId = num(row.organizationId);
        const sourceId = num(row.sourceId);
        return organizationId === null || sourceId === null
          ? null
          : { organizationId, sourceId, flagEndsAt: num(row.flagEndsAt) };
      }),
      includesRemovedMailboxes: mail.includesRemovedMailboxes === true,
      statusUnreliableEver: num(mail.statusUnreliableEver),
      spamGaveUp: num(mail.spamGaveUp),
      spamSweepFailed: num(mail.spamSweepFailed),
    },
    loginCache: login && {
      keptLonger: typeof login.keptLonger === 'boolean' ? login.keptLonger : null,
      since: num(login.since),
      reasons: list(login.reasons, (row) => {
        const code = str(row.code);
        return code === null ? null : { code, text: str(row.text) ?? code, until: num(row.until) };
      }),
      noted: isRecord(login.noted)
        ? Object.entries(login.noted).flatMap(([code, value]) => {
            const count = num(value);
            return count === null ? [] : [{ code, count }];
          })
        : [],
    },
  };
};

export const jobActivityService = {
  /** null: this server does not have the report yet (an older backend). */
  get: async (): Promise<JobActivityReport | null> => {
    try {
      const response = await apiClient.get<ApiResponse<unknown>>(
        '/api/admin/maintenance/job-activity'
      );
      return normaliseJobActivity(response.data.data);
    } catch (error) {
      if (isRouteAbsent(error)) return null;
      throw error;
    }
  },
};
