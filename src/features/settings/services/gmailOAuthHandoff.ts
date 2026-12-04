import { gmailHandoff, type OAuthCode, type OAuthFailure } from '@/lib/oauthHandoff';

/** Gmail's side of the shared hand-off (oauthHandoff.ts); every name and key is as it always was. */
export const GMAIL_OAUTH_CHANNEL = gmailHandoff.channelName;
export const GMAIL_OAUTH_PENDING_CONFIG_KEY = gmailHandoff.pendingConfigKey;
export const GMAIL_OAUTH_POPUP_KEY = gmailHandoff.popupKey;
export const GMAIL_OAUTH_PAYLOAD_KEY = gmailHandoff.payloadKey;

export type GmailOAuthHandoff = OAuthCode;
/** Google refused or the user declined (`error=` on the callback): the flow fails at once. */
export type GmailOAuthFailure = OAuthFailure;

export { oauthErrorText } from '@/lib/oauthHandoff';
export const announceGmailOAuthCode = gmailHandoff.announceCode;
export const announceGmailOAuthError = gmailHandoff.announceError;
export const listenForGmailOAuthCode = gmailHandoff.listen;
export const isPendingRedirect = gmailHandoff.isPendingRedirect;
