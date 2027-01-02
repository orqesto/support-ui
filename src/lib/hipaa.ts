import { getErrorBody, getErrorStatus } from '@/lib/errorMessages';

/** What a person sees wherever HIPAA mode switches something off (the backend's own words). */
export const HIPAA_OFF_TEXT = 'Off in HIPAA mode';

/** True for the refusal of HIPAA mode: never a lost permission and never a lost session. */
export const isHipaaBlocked = (error: unknown): boolean =>
  getErrorStatus(error) === 403 &&
  (getErrorBody(error) ?? ({} as { code?: unknown })).code === 'HIPAA_MODE_BLOCKED';
