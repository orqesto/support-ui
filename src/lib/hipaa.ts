import { getErrorBody, getErrorStatus } from '@/lib/errorMessages';

/** What a person sees wherever HIPAA mode switches something off (the backend's own words). */
export const HIPAA_OFF_TEXT = 'Off in HIPAA mode';

/** The backend's code on the 403 that HIPAA mode answers. */
export const HIPAA_BLOCKED_CODE = 'HIPAA_MODE_BLOCKED';

/** True for the refusal of HIPAA mode: never a lost permission and never a lost session. */
export const isHipaaBlocked = (error: unknown): boolean =>
  getErrorStatus(error) === 403 && getErrorBody(error)?.code === HIPAA_BLOCKED_CODE;

/** Channels (and connection types) HIPAA mode switches off. Mail (`email`) stays on. */
const BLOCKED_TYPES: ReadonlySet<string> = new Set([
  'slack',
  'telegram',
  'whatsapp',
  'gmail',
  'jira',
  'confluence',
]);

export const isHipaaBlockedType = (type: string | null | undefined): boolean =>
  typeof type === 'string' && BLOCKED_TYPES.has(type.toLowerCase());

/** A failed call in the words for a person: HIPAA mode's own words, else `fallback`. */
export const hipaaTextOr = (error: unknown, fallback: string): string =>
  isHipaaBlocked(error) ? HIPAA_OFF_TEXT : fallback;
