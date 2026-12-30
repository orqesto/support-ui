import type {
  DocumentCheck,
  LoadTestCardState,
  LoadTestJob,
  RunStatus,
  ToolRun,
} from '@/services/loadTest.service';

/** The load-test card's numbers and states in words. */

export const STATUS_BADGE: Record<
  RunStatus,
  { variant: 'info' | 'success' | 'danger' | 'secondary' | 'warning'; label: string }
> = {
  running: { variant: 'info', label: 'Running' },
  done: { variant: 'success', label: 'Done' },
  failed: { variant: 'danger', label: 'Failed' },
  stopped: { variant: 'secondary', label: 'Stopped' },
  interrupted: { variant: 'warning', label: 'Interrupted by a restart' },
};

const sizeText = (scale: 'trial' | 'full' | null): string =>
  scale === null ? 'size not known' : scale === 'trial' ? '2% trial' : 'full size';

export const dataText = ({ workspaces, state }: LoadTestCardState): string => {
  if (workspaces === null) return 'Not known: the database did not answer in time.';
  if (workspaces.length === 0 && state.data?.phase !== 'creating') return 'None on this server.';
  const { data } = state;
  const phase =
    data === null
      ? 'not made by this card, or its record is lost'
      : `${sizeText(data.scale)}, ${
          { creating: 'not complete', complete: 'complete', removing: 'being removed' }[data.phase]
        }`;
  return `${workspaces.length} of 7 workspaces, ${phase}.`;
};

export const minutesText = (ms: number): string => {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
};

/** Time left of the step now, from its own speed; null while there is too little to tell. */
export const stepTimeLeft = (
  progress: NonNullable<LoadTestJob['progress']>,
  now: number
): string | null => {
  const took = now - Date.parse(progress.stepStartedAt);
  if (progress.done <= 0 || progress.done >= progress.total || took < 10_000) return null;
  return minutesText((took / progress.done) * (progress.total - progress.done));
};

export const jobText = (job: LoadTestJob, now: number): string | null => {
  if (job.status !== 'running') return null;
  if (job.waiting?.for === 'queue') {
    const { jobs, more } = job.waiting;
    return `Waiting for ${jobs.toLocaleString()}${more ? '+' : ''} queued jobs of these workspaces to end`;
  }
  if (job.waiting?.for === 'lock') return 'Waiting for the last step of the run before it to end';
  const { progress } = job;
  // The removal tells no steps: its lines are under "Last output".
  if (job.kind === 'remove') return 'Removing. The last output says what it is at';
  if (!progress) return 'Starting';
  const left = stepTimeLeft(progress, now);
  return (
    `Workspace ${progress.workspace} of ${progress.workspaces} (${progress.slug}) · ${progress.step} · ` +
    `${progress.done.toLocaleString()} of ${progress.total.toLocaleString()}` +
    (left ? ` · about ${left} left in this step` : '')
  );
};

export const documentText = (check: DocumentCheck | null): string => {
  if (!check) return 'Not started. It starts by itself when the test data is complete.';
  const held =
    check.held > 0 ? ` · ${check.held.toLocaleString()} held: the AI gave no answer` : '';
  return `${check.left.toLocaleString()} of ${check.total.toLocaleString()} documents left${held}`;
};

export const toolText = (run: ToolRun, now: number): string => {
  const settings = Object.entries(run.settings)
    .map(([name, value]) => `${SETTING[name] ?? name} ${value.toLocaleString()}`)
    .join(' · ');
  if (run.status !== 'running') return `Last run: ${settings}`;
  if (run.progress) {
    return `${settings} · ${run.progress.done.toLocaleString()} of ${run.progress.total.toLocaleString()} sent`;
  }
  const left = run.endsAt ? Date.parse(run.endsAt) - now : 0;
  return left > 0 ? `${settings} · ends in ${minutesText(left)}` : settings;
};
const SETTING: Record<string, string> = {
  perMinute: 'per minute',
  minutes: 'minutes',
  messages: 'messages',
  workspace: 'workspace',
};

export const serverText = ({ owner, queue }: LoadTestCardState): string | null => {
  if (!owner) return null;
  const parts = [
    owner.cores !== null && `${owner.cores} processor core${owner.cores === 1 ? '' : 's'}`,
    owner.memoryMb !== null &&
      `memory ${owner.memoryMb.toLocaleString()}${
        owner.memoryLimitMb === null ? '' : ` of ${owner.memoryLimitMb.toLocaleString()}`
      } MB`,
    `${queue.jobs.toLocaleString()}${queue.more ? '+' : ''} queued jobs of the test workspaces`,
  ].filter(Boolean);
  return `${owner.split ? 'Worker container' : 'Backend container'}: ${parts.join(' · ')}`;
};

/** A whole number (or any, with `whole` false) in the range, or null. */
export const numberIn = (text: string, min: number, max: number, whole = true): number | null => {
  const value = Number(text);
  if (text.trim() === '' || !Number.isFinite(value) || value < min || value > max) return null;
  return whole && !Number.isInteger(value) ? null : value;
};
