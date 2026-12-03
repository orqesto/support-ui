import { apiClient } from '@/lib/api-client';
import {
  microsoftFailure,
  microsoftFailureText,
  type MicrosoftFailure,
  type MicrosoftFailureKind,
} from '@/lib/microsoftOAuthFailures';
import { microsoftHandoff } from '@/lib/oauthHandoff';

/**
 * ⛔ Nothing here logs an error object: a failed request carries the code and the state in its
 * config. Failures become a kind and our own text (microsoftOAuthFailures).
 */

/** The server opens the mailbox before it answers and may take up to a minute. */
export const MICROSOFT_CALLBACK_TIMEOUT_MS = 70_000;
/** The server's own life of a sign-in. */
const SIGN_IN_LIFE_MS = 15 * 60 * 1000;
const SIGN_IN_PAGE = 'https://login.microsoftonline.com/';

export type MicrosoftConnectRequest = {
  /** Sign in again for this source: it must come back for the same mailbox. */
  sourceId?: number;
  bulkImportDays?: number;
  /** Sent only to switch it on: `false` would switch off a mailbox that is already connected. */
  isKnowledgeBase?: true;
  startPaused?: true;
};

export type MicrosoftConnected = {
  ok: true;
  data: { id: number; name: string; email: string };
  kbMiningDeferred?: 'plan_inactive';
  /** Was the mailbox here before? Absent on an older server. */
  reconnected?: boolean;
};
export type MicrosoftConnectResult = MicrosoftConnected | MicrosoftFailure;

/** What the page needs after the full-page sign-in, when all its state is gone. */
export type MicrosoftResume = {
  /** Every mailbox of the workspace before the sign-in; null when it could not be read. */
  preConnectIds: number[] | null;
  departmentIds: number[];
  defaultDepartmentId?: number;
};
export type MicrosoftRedirectResult = {
  result: MicrosoftConnectResult;
  request: MicrosoftConnectRequest;
  resume: MicrosoftResume;
};

const fail = (kind: MicrosoftFailureKind): MicrosoftFailure => microsoftFailure(null, kind);

/** The state in Microsoft's address; null when it is not Microsoft's sign-in page or has none. */
const stateOf = (authUrl: string): string | null => {
  if (!authUrl.startsWith(SIGN_IN_PAGE)) return null;
  const state = new URL(authUrl).searchParams.get('state');
  return state === '' ? null : state;
};

const getConfig = async (): Promise<{ available?: boolean }> => {
  const response = await apiClient.get<{ data?: { available?: boolean } }>(
    '/api/oauth/microsoft/config'
  );
  return response.data.data ?? {};
};

/** The address of Microsoft's sign-in page and the state in it. */
const start = async (
  sourceId: number | undefined
): Promise<{ authUrl: string; state: string } | MicrosoftFailure> => {
  try {
    const response = await apiClient.post<{ data?: { authUrl?: string } }>(
      '/api/oauth/microsoft/authorize',
      sourceId === undefined ? {} : { sourceId }
    );
    const authUrl = response.data.data?.authUrl ?? '';
    const state = stateOf(authUrl);
    return state ? { authUrl, state } : fail('failed');
  } catch (error) {
    const failure = microsoftFailure(error);
    // Nothing was sent to Microsoft yet, so nothing can be connected already.
    return failure.kind === 'no_answer' || failure.kind === 'unclear' ? fail('failed') : failure;
  }
};

const finish = async (
  code: string,
  state: string,
  request: MicrosoftConnectRequest
): Promise<MicrosoftConnectResult> => {
  const { bulkImportDays, isKnowledgeBase, startPaused } = request;
  try {
    const response = await apiClient.post<{
      data?: MicrosoftConnected['data'];
      kbMiningDeferred?: string;
      reconnected?: unknown;
    }>(
      '/api/oauth/microsoft/callback',
      {
        code,
        state,
        ...(bulkImportDays === undefined ? {} : { bulkImportDays }),
        ...(isKnowledgeBase ? { isKnowledgeBase } : {}),
        ...(startPaused ? { startPaused } : {}),
      },
      { timeout: MICROSOFT_CALLBACK_TIMEOUT_MS }
    );
    if (!response.data.data) return fail('no_answer');
    const { reconnected } = response.data;
    return {
      ok: true,
      data: response.data.data,
      ...(typeof reconnected === 'boolean' ? { reconnected } : {}),
      ...(response.data.kbMiningDeferred === 'plan_inactive'
        ? { kbMiningDeferred: 'plan_inactive' as const }
        : {}),
    };
  } catch (error) {
    return microsoftFailure(error);
  }
};

/** A window name of its own for each flow: a shared one let a second flow take over the first. */
const POPUP_LOAD_ID = Date.now().toString(36);
let popupFlowSeq = 0;

const openPopup = (): Window | null => {
  popupFlowSeq += 1;
  const left = window.screen.width / 2 - 300;
  const top = window.screen.height / 2 - 350;
  const popup = window.open(
    'about:blank',
    `microsoft_oauth_${POPUP_LOAD_ID}_${popupFlowSeq}`,
    `width=600,height=700,left=${left},top=${top}`
  );
  if (!popup) return null;
  // The pop-up holds its own COPY of this tab's storage: mark it as a pop-up and clear a redirect
  // this tab started. If that cannot be written, the callback page could not tell the two apart.
  try {
    popup.sessionStorage.setItem(microsoftHandoff.popupKey, '1');
    popup.sessionStorage.removeItem(microsoftHandoff.pendingConfigKey);
    popup.sessionStorage.removeItem(microsoftHandoff.payloadKey);
    return popup;
  } catch {
    popup.close();
    return null;
  }
};

/** Waits for THIS flow's code (its state), takes it once, and finishes. */
const waitForCode = (
  flowState: string,
  popup: Window,
  request: MicrosoftConnectRequest,
  { signal, onFinishing }: { signal?: AbortSignal; onFinishing?: () => void }
): Promise<MicrosoftConnectResult> =>
  new Promise((resolve) => {
    let over = false;
    const stop = () => {
      over = true;
      clearTimeout(timer);
      window.removeEventListener('message', onMessage);
      signal?.removeEventListener('abort', onAbort);
    };
    const end = (result: MicrosoftConnectResult) => {
      stop();
      channel.stop();
      resolve(result);
    };
    const onCode = ({ code, state }: { code: string; state: string }) => {
      if (over || state !== flowState) return;
      // Taken once: the state and the code work once, a second request would report a failure.
      stop();
      channel.acknowledge(state);
      onFinishing?.();
      void finish(code, state, request).then((result) => {
        channel.stop();
        resolve(result);
      });
    };
    const onError = ({ state, error }: { state: string; error: string }) => {
      if (over || state !== flowState) return;
      end({ ok: false, kind: error as MicrosoftFailureKind, text: microsoftFailureText(error) });
    };
    const onMessage = (event: MessageEvent) => {
      if (event.origin === window.location.origin) {
        microsoftHandoff.read(event.data, onCode, onError);
      }
    };
    const onAbort = () => {
      popup.close();
      end(fail('cancelled'));
    };
    const channel = microsoftHandoff.listen(onCode, onError);
    window.addEventListener('message', onMessage);
    signal?.addEventListener('abort', onAbort);
    // `popup.closed` is not read: Microsoft's pages make it look closed while it is open.
    const timer = setTimeout(() => end(fail('timed_out')), SIGN_IN_LIFE_MS);
    if (signal?.aborted) onAbort();
  });

const connectWithPopup = async (
  request: MicrosoftConnectRequest,
  options: { signal?: AbortSignal; onFinishing?: () => void } = {}
): Promise<MicrosoftConnectResult> => {
  // Opened before any await: browsers block a window that is not a direct answer to the click.
  const popup = openPopup();
  if (!popup) return fail('popup_blocked');
  const started = await start(request.sourceId);
  if ('ok' in started || options.signal?.aborted) {
    popup.close();
    return 'ok' in started ? started : fail('cancelled');
  }
  const result = waitForCode(started.state, popup, request, options);
  popup.location.href = started.authUrl;
  return result;
};

/** The way without a pop-up: the whole page goes to Microsoft and comes back. */
const redirectToOAuth = async (
  request: MicrosoftConnectRequest,
  resume: MicrosoftResume,
  goTo: (url: string) => void = (url) => {
    window.location.href = url;
  }
): Promise<MicrosoftFailure | { ok: true }> => {
  const started = await start(request.sourceId);
  if ('ok' in started) return started;
  // Never the state: its presence only says that this tab is the redirect flow.
  sessionStorage.setItem(microsoftHandoff.pendingConfigKey, JSON.stringify({ request, resume }));
  goTo(started.authUrl);
  return { ok: true };
};

const numbers = (value: unknown): number[] =>
  Array.isArray(value) ? value.filter((each): each is number => typeof each === 'number') : [];

const parse = (raw: string | null): Record<string, unknown> | null => {
  try {
    const value: unknown = raw === null ? null : JSON.parse(raw);
    return typeof value === 'object' ? (value as Record<string, unknown> | null) : null;
  } catch {
    return null;
  }
};

/**
 * Finish a full-page sign-in that came back. Both keys are cleared BEFORE the request, so a second
 * call, a refresh or the back button sends nothing. Null when nothing came back.
 */
const consumePendingRedirectResult = async (): Promise<MicrosoftRedirectResult | null> => {
  const rawPending = sessionStorage.getItem(microsoftHandoff.pendingConfigKey);
  const payload = parse(sessionStorage.getItem(microsoftHandoff.payloadKey));
  sessionStorage.removeItem(microsoftHandoff.pendingConfigKey);
  sessionStorage.removeItem(microsoftHandoff.payloadKey);
  if (rawPending === null || !payload) return null;

  const pending = parse(rawPending) ?? {};
  const request = (pending.request ?? {}) as MicrosoftConnectRequest;
  const saved = (pending.resume ?? {}) as Partial<MicrosoftResume>;
  const { code, state } = payload;
  return {
    result:
      typeof code === 'string' && typeof state === 'string'
        ? await finish(code, state, request)
        : fail('failed'),
    request,
    resume: {
      preConnectIds: Array.isArray(saved.preConnectIds) ? numbers(saved.preConnectIds) : null,
      departmentIds: numbers(saved.departmentIds),
      defaultDepartmentId: saved.defaultDepartmentId,
    },
  };
};

export const microsoftOAuthService = {
  getConfig,
  connectWithPopup,
  redirectToOAuth,
  consumePendingRedirectResult,
  /** Is a full-page sign-in waiting to be finished? Read before consume, which clears it. */
  hasPendingRedirectResult: (): boolean =>
    sessionStorage.getItem(microsoftHandoff.pendingConfigKey) !== null &&
    sessionStorage.getItem(microsoftHandoff.payloadKey) !== null,
};
