/**
 * How a sign-in pop-up hands its code to the app window, for each provider apart. The provider's
 * pages sever `window.opener` (COOP), so postMessage cannot always reach the app, and
 * sessionStorage is per tab: the flow timed out ("OAuth flow timed out"). A BroadcastChannel
 * reaches every same-origin tab without storing the code anywhere; the app window accepts only the
 * message carrying ITS flow's `state` (the BE consumes the state on first use; a code is
 * single-use) and acknowledges it, so the pop-up knows a window took the code before it closes.
 *
 * ⛔ Channel, message types and storage keys all carry the provider's name, so a Microsoft code can
 * never reach the Gmail flow, nor the reverse, whatever else is open or left over.
 */
export type OAuthProvider = 'gmail' | 'microsoft';

export type OAuthCode = { code: string; state: string };
export type OAuthFailure = { state: string; error: string };

type Message = { type?: unknown; state?: unknown; code?: unknown; error?: unknown };

const createOAuthHandoff = (provider: OAuthProvider) => {
  const prefix = provider.toUpperCase();
  const successType = `${prefix}_OAUTH_SUCCESS`;
  const errorType = `${prefix}_OAUTH_ERROR`;
  const ackType = `${prefix}_OAUTH_ACK`;
  const channelName = `${provider}_oauth`;
  const pendingConfigKey = `${provider}_oauth_pending_config`;
  const popupKey = `${provider}_oauth_popup`;

  /** A code or an error of THIS provider, whichever path brought it; anything else is ignored. */
  const read = (
    raw: unknown,
    onCode: (handoff: OAuthCode) => void,
    onError: (failure: OAuthFailure) => void
  ): void => {
    const data = raw as Message | null | undefined;
    if (typeof data?.state !== 'string') return;
    if (data.type === errorType && typeof data.error === 'string') {
      onError(data as OAuthFailure);
    } else if (data.type === successType && typeof data.code === 'string') {
      onCode(data as OAuthCode);
    }
  };

  return {
    provider,
    channelName,
    /** sessionStorage key of the full-page redirect flow's pending config. */
    pendingConfigKey,
    /**
     * sessionStorage key connectWithPopup sets in the POP-UP's own copy before it navigates: the
     * callback page there is a pop-up, whatever else its copy holds and whether or not the
     * provider severed the opener.
     */
    popupKey,
    /** sessionStorage key the callback page hands the redirect flow's code+state over in. */
    payloadKey: `${provider}_oauth_payload`,
    read,
    successMessage: (code: string, state: string) => ({ type: successType, code, state }),
    errorMessage: (state: string, error: string) => ({ type: errorType, state, error }),

    /**
     * Callback page: announce the code and wait for the app window's acknowledgement of THIS
     * state. Returns the stop function, or null when the browser has no channel.
     */
    announceCode: (code: string, state: string, onAck: () => void): (() => void) | null => {
      if (typeof BroadcastChannel === 'undefined') return null;
      const channel = new BroadcastChannel(channelName);
      channel.onmessage = (event: MessageEvent) => {
        const data = event.data as Message | null;
        if (data?.type === ackType && data.state === state) onAck();
      };
      channel.postMessage({ type: successType, code, state });
      return () => channel.close();
    },

    /**
     * Callback page: the provider sent `error=` for this flow's state — tell the app window now,
     * so it fails the flow instead of waiting out its timeout. No channel: the opener's
     * postMessage is the only way.
     */
    announceError: (state: string, error: string): void => {
      if (typeof BroadcastChannel === 'undefined') return;
      const channel = new BroadcastChannel(channelName);
      channel.postMessage({ type: errorType, state, error });
      channel.close();
    },

    /**
     * App window: listen on the channel for codes and errors. Every message is handed on — the
     * caller's flow is THE one place that checks the state (its own flow only) and acknowledges,
     * once, on this same channel, whichever path delivered the code. No channel: nothing is
     * listened for and nothing is acknowledged.
     */
    listen: (
      onCode: (handoff: OAuthCode) => void,
      onError: (failure: OAuthFailure) => void
    ): { stop: () => void; acknowledge: (state: string) => void } => {
      if (typeof BroadcastChannel === 'undefined') {
        return { stop: () => undefined, acknowledge: () => undefined };
      }
      const channel = new BroadcastChannel(channelName);
      channel.onmessage = (event: MessageEvent) => read(event.data, onCode, onError);
      return {
        stop: () => channel.close(),
        acknowledge: (state: string) => channel.postMessage({ type: ackType, state }),
      };
    },

    /**
     * Callback page: is THIS tab the full-page redirect flow? The redirect stores a pending config
     * (never the state, nor anything derived from it) before it leaves. Not a redirect:
     *  - a pop-up this bundle opened (its own copy is marked with popupKey and holds no config);
     *  - a window with a live opener — a redirect tab has none; this covers a pop-up opened by a
     *    tab still on the bundle before the mark, whose copy may hold a stale config.
     * The backend checks the state itself (single use) when the code is exchanged.
     */
    isPendingRedirect: (hasLiveOpener: boolean): boolean =>
      !hasLiveOpener &&
      sessionStorage.getItem(popupKey) === null &&
      sessionStorage.getItem(pendingConfigKey) !== null,
  };
};

export type OAuthHandoff = ReturnType<typeof createOAuthHandoff>;

export const gmailHandoff = createOAuthHandoff('gmail');
export const microsoftHandoff = createOAuthHandoff('microsoft');

/** The words for Google's `error=` codes — the callback page and the app window show the same. */
const OAUTH_ERROR_TEXT: Record<string, string> = {
  access_denied: 'Access was denied. Please try again.',
  invalid_request: 'The authorization request was invalid.',
  invalid_client: 'OAuth client configuration error.',
  server_error: 'The authorization server encountered an error.',
  temporarily_unavailable: 'The service is temporarily unavailable. Please try again.',
};
export const oauthErrorText = (error: string): string =>
  OAUTH_ERROR_TEXT[error] ?? 'Authorization failed. Please try again.';
