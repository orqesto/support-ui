import { getErrorBody, getErrorStatus } from '@/lib/errorMessages';

/** What a person sees wherever HIPAA mode switches something off (the backend's own words). */
export const HIPAA_OFF_TEXT = 'Off in HIPAA mode';

/** The backend's code on the 403 that HIPAA mode answers. */
export const HIPAA_BLOCKED_CODE = 'HIPAA_MODE_BLOCKED';

/** True for the refusal of HIPAA mode: never a lost permission and never a lost session. */
export const isHipaaBlocked = (error: unknown): boolean =>
  getErrorStatus(error) === 403 && getErrorBody(error)?.code === HIPAA_BLOCKED_CODE;
