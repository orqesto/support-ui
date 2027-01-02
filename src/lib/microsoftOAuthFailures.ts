import { apiErrorMessage, apiErrorStatus } from '@/lib/apiError';
import { isHipaaBlocked } from '@/lib/hipaa';

/**
 * Why a Microsoft 365 sign-in did not connect the mailbox, in our own words. Microsoft's
 * `error_description` only picks the kind; it is never shown, sent on or logged.
 */
const FAILURE_TEXT = {
  denied:
    'You did not give Odly access, so nothing was connected. Start again and accept the request.',
  admin_approval:
    'Your Microsoft 365 administrator must allow Odly first. Ask them to approve it, then start again.',
  interaction:
    'Microsoft needs one more step from you, such as a security check. Start again and finish every step.',
  wrong_account:
    'You signed in with a different account. Nothing was changed. Start again and choose the account of this mailbox.',
  limit:
    'Your plan has no room for another mailbox. Pause a channel or upgrade your plan, then start again.',
  already_connected:
    'This mailbox is already connected to this workspace in another way. Remove that connection first, then connect it with Microsoft.',
  other_workspace:
    'This mailbox is in use in another workspace. Disconnect it there first, then start again.',
  trial_used:
    'This mailbox already had a free trial in another workspace. Choose a plan to connect it. Free is fine too.',
  imap_off:
    'Microsoft does not let Odly open this mailbox. Ask your Microsoft 365 administrator to switch on IMAP for it, wait a few minutes, then start again.',
  temporary: 'Microsoft is not answering right now. Nothing was saved. Try again in a few minutes.',
  not_configured:
    'This server is not set up for Microsoft 365 mailboxes. Ask the person who runs it.',
  expired: 'This sign-in is too old or was already used. Start again.',
  permissions:
    'Microsoft did not give Odly every permission it needs. Start again and accept all of them, or ask your Microsoft 365 administrator to allow them.',
  no_mailbox: 'This Microsoft account has no mailbox. Start again with an account that has one.',
  no_permission: 'You are not allowed to connect mailboxes here. Ask a workspace admin.',
  hipaa_off:
    'Off in HIPAA mode: this server is not allowed to connect to Microsoft 365. Ask the person who runs it.',
  not_found: 'This mailbox is no longer in this workspace. Connect it as a new one.',
  popup_blocked: 'Your browser blocked the Microsoft window.',
  cancelled: 'The sign-in was stopped. Nothing was connected.',
  timed_out: 'The sign-in took too long. Start again.',
  no_answer:
    'The answer took too long. The mailbox may be connected already. Check the list before you try again.',
  unclear: 'Something went wrong. Check the list of mailboxes before you try again.',
  failed: 'Something went wrong. Nothing was saved. Start again.',
} as const;

export type MicrosoftFailureKind = keyof typeof FAILURE_TEXT;
export const MICROSOFT_FAILURE_KINDS = Object.keys(FAILURE_TEXT) as MicrosoftFailureKind[];
export type MicrosoftFailure = { ok: false; kind: MicrosoftFailureKind; text: string };

export const microsoftFailureText = (kind: string): string =>
  Object.hasOwn(FAILURE_TEXT, kind)
    ? FAILURE_TEXT[kind as MicrosoftFailureKind]
    : FAILURE_TEXT.failed;

const KIND_OF_CODE: Record<string, MicrosoftFailureKind> = {
  MICROSOFT_WRONG_ACCOUNT: 'wrong_account',
  MICROSOFT_IMAP_OFF: 'imap_off',
  MICROSOFT_TEMPORARY: 'temporary',
  MICROSOFT_OAUTH_NOT_CONFIGURED: 'not_configured',
  MICROSOFT_STATE_INVALID: 'expired',
  MICROSOFT_SIGN_IN_FAILED: 'expired',
  MICROSOFT_SCOPES_MISSING: 'permissions',
  MICROSOFT_NO_REFRESH_TOKEN: 'permissions',
  MICROSOFT_NO_MAILBOX: 'no_mailbox',
  MAILBOX_ALREADY_CONNECTED: 'already_connected',
  MAILBOX_IN_OTHER_WORKSPACE: 'other_workspace',
  MAILBOX_TRIAL_USED: 'trial_used',
  PLAN_CHANNEL_LIMIT: 'limit',
  PERMISSION_DENIED: 'no_permission',
};
/** The server's sentence names the mailbox, which ours cannot. Written for the person (4xx only). */
const SERVER_TEXT_KINDS: ReadonlySet<MicrosoftFailureKind> = new Set(['wrong_account', 'imap_off']);

const kindOf = (error: unknown): MicrosoftFailureKind => {
  const code = (error as { data?: { code?: unknown } } | null)?.data?.code;
  const known = typeof code === 'string' ? KIND_OF_CODE[code] : undefined;
  if (known) return known;
  // Before the status: this 403 says nothing about the person's rights.
  if (isHipaaBlocked(error)) return 'hipaa_off';
  const status = apiErrorStatus(error);
  if (status === 403) return 'no_permission';
  if (status === 404) return 'not_found';
  // No answer at all, or a proxy that gave up waiting: the server may still have saved it.
  if (status === undefined || status === 502 || status === 504) return 'no_answer';
  // A server error without a code of ours does not prove that nothing was saved.
  return status >= 500 ? 'unclear' : 'failed';
};

/** The failure for a refused request, or for a kind that is already known. */
export const microsoftFailure = (
  error: unknown,
  kind: MicrosoftFailureKind = kindOf(error)
): MicrosoftFailure => ({
  ok: false,
  kind,
  text: SERVER_TEXT_KINDS.has(kind)
    ? apiErrorMessage(error, FAILURE_TEXT[kind])
    : FAILURE_TEXT[kind],
});

/** 65001: not consented yet. 90094, 90093 and 90095: an administrator has to do it. */
const ADMIN_WORDS = /AADSTS(65001|9009[345])|admin(istrator)?\b[^.]*\b(approv|consent|grant)/i;
const USER_DECLINED = /AADSTS65004/;

/** What Microsoft's `error` and `error_description` on the callback address mean. */
export const classifyMicrosoftReturn = (
  error: string,
  description: string
): MicrosoftFailureKind => {
  if (USER_DECLINED.test(description)) return 'denied';
  if (error === 'consent_required' || ADMIN_WORDS.test(description)) return 'admin_approval';
  if (error === 'interaction_required') return 'interaction';
  if (error === 'access_denied') return 'denied';
  if (error === 'temporarily_unavailable' || error === 'server_error') return 'temporary';
  return 'failed';
};
