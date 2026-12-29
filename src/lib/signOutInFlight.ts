/**
 * An automatic sign-out on its way to the server (lib/idleSignOut.ts), and the sign-in that must
 * wait for it: answered after the sign-in, the sign-out would delete the new cookies.
 *
 * A leaf: the client (lib/api-client.ts) runs `signInAfterSignOut` before every request, and the
 * sign-out says here what is on its way. With no sign-out on its way nothing waits.
 */

/** The sign-out's own request (lib/idleSignOut.ts sends it): never held back. */
const SESSION_END_URL = '/api/auth/refresh/end';
/** How long anything waits for the server's answer to a sign-out. */
export const SIGN_OUT_WAIT_MS = 3_000;

let ending: Promise<void> | null = null;
let endingAbort: AbortController | null = null;

/** `call` settles when the server has answered (or the request failed); `abort` drops the request. */
export const noteSignOutOnItsWay = (call: Promise<void>, abort: AbortController): void => {
  ending = call;
  endingAbort = abort;
  void call.then(() => {
    if (ending !== call) return;
    ending = null;
    endingAbort = null;
  });
};

/**
 * A sign-in waits for the sign-out's answer. Not for ever: a server that has not answered by then
 * is no longer listened to — the request is dropped, so its late answer cannot touch the cookies
 * the sign-in is about to get. (The server may have ended the old session all the same; if it did
 * not, its own limit does.)
 */
export const signInAfterSignOut = async <Config extends { url?: string }>(
  config: Config
): Promise<Config> => {
  const url = config.url ?? '';
  if (ending !== null && url.includes('/api/auth/') && !url.includes(SESSION_END_URL)) {
    await Promise.race([ending, new Promise((resolve) => setTimeout(resolve, SIGN_OUT_WAIT_MS))]);
    if (ending !== null) endingAbort?.abort();
  }
  return config;
};

/** Test seam: nothing is on its way. */
export const forgetSignOutOnItsWay = (): void => {
  ending = null;
  endingAbort = null;
};
