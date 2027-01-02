import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const post =
  vi.fn<(url: string, body?: unknown, options?: { timeout?: number }) => Promise<unknown>>();
vi.mock('@/lib/api-client', () => ({
  apiClient: {
    post: (url: string, body?: unknown, options?: { timeout?: number }) => post(url, body, options),
    get: () =>
      Promise.resolve({
        data: {
          success: true,
          data: { hasConfig: true, available: true, redirectUri: 'https://app.example/cb' },
        },
      }),
  },
}));
const logged = vi.hoisted(() => vi.fn());
vi.mock('@/lib/logger', () => ({
  logger: { error: logged, warn: logged, info: logged, debug: logged },
}));

const { microsoftOAuthService, MICROSOFT_CALLBACK_TIMEOUT_MS } = await import(
  '../microsoft-oauth.service'
);
const { gmailOAuthService } = await import('../gmail-oauth.service');
const { announceGmailOAuthCode } = await import('../gmailOAuthHandoff');
const { microsoftHandoff } = await import('@/lib/oauthHandoff');
const { classifyMicrosoftReturn, microsoftFailure, MICROSOFT_FAILURE_KINDS } = await import(
  '@/lib/microsoftOAuthFailures'
);

const AUTH = 'https://login.microsoftonline.com/organizations/oauth2/v2.0/authorize?state=m1';
const flush = () => new Promise((resolve) => setTimeout(resolve, 20));
const calls = (url: string) => post.mock.calls.filter(([each]) => each === url);
const refused = (status: number, code?: string, error = 'server words') =>
  Object.assign(new Error(error), { status, data: { success: false, error, code } });

const popup = () => ({
  close: vi.fn(),
  location: { href: '' },
  sessionStorage: { removeItem: vi.fn(), setItem: vi.fn() },
});
let opened: ReturnType<typeof popup>;

beforeEach(() => {
  sessionStorage.clear();
  post.mockReset();
  logged.mockReset();
  post.mockImplementation((url: string) =>
    Promise.resolve({
      data: {
        success: true,
        data: url.endsWith('/authorize')
          ? { authUrl: url.includes('gmail') ? 'https://accounts.example/auth?state=m1' : AUTH }
          : { id: 7, name: 'box@example.com', email: 'box@example.com' },
      },
    })
  );
  opened = popup();
  vi.spyOn(window, 'open').mockImplementation(() => opened as unknown as Window);
});
afterEach(() => vi.restoreAllMocks());

describe('Microsoft sign-in in a pop-up', () => {
  it('sends the code once to the Microsoft endpoint, with a 70 second limit', async () => {
    const onFinishing = vi.fn();
    const flow = microsoftOAuthService.connectWithPopup(
      { bulkImportDays: 30, startPaused: true },
      { onFinishing }
    );
    await flush();
    expect(opened.location.href).toBe(AUTH);
    microsoftHandoff.announceCode('code1', 'm1', vi.fn());
    // The same code by both paths, as a pop-up with a live opener sends it.
    for (let turn = 0; turn < 2; turn += 1)
      window.dispatchEvent(
        new MessageEvent('message', {
          data: microsoftHandoff.successMessage('code1', 'm1'),
          origin: window.location.origin,
        })
      );
    await expect(flow).resolves.toMatchObject({ ok: true, data: { id: 7 } });
    await flush();
    expect(onFinishing).toHaveBeenCalledTimes(1);
    expect(calls('/api/oauth/microsoft/callback')).toEqual([
      [
        '/api/oauth/microsoft/callback',
        { code: 'code1', state: 'm1', bulkImportDays: 30, startPaused: true },
        { timeout: MICROSOFT_CALLBACK_TIMEOUT_MS },
      ],
    ]);
    expect(MICROSOFT_CALLBACK_TIMEOUT_MS).toBe(70_000);
    expect(calls('/api/oauth/gmail/callback')).toHaveLength(0);
  });

  it('marks only its own provider in the pop-up, and reconnects with the source id', async () => {
    const abort = new AbortController();
    const flow = microsoftOAuthService.connectWithPopup({ sourceId: 42 }, { signal: abort.signal });
    await flush();
    expect(opened.sessionStorage.setItem).toHaveBeenCalledWith('microsoft_oauth_popup', '1');
    expect(calls('/api/oauth/microsoft/authorize')[0][1]).toEqual({ sourceId: 42 });
    abort.abort();
    await flow;
  });

  it('a Gmail code is never sent to Microsoft, and a Microsoft code never to Gmail', async () => {
    const microsoft = microsoftOAuthService.connectWithPopup({});
    const gmail = gmailOAuthService.connectWithPopup({});
    await flush();
    const own = (type: string) =>
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { type, code: 'x', state: 'm1' },
          origin: window.location.origin,
        })
      );
    // Same state on purpose: the provider alone must keep them apart.
    own('GMAIL_OAUTH_SUCCESS');
    await flush();
    expect(calls('/api/oauth/microsoft/callback')).toHaveLength(0);
    expect(calls('/api/oauth/gmail/callback')).toHaveLength(1);
    own('MICROSOFT_OAUTH_SUCCESS');
    await Promise.all([microsoft, gmail]);
    expect(calls('/api/oauth/microsoft/callback')).toHaveLength(1);
    expect(calls('/api/oauth/gmail/callback')).toHaveLength(1);
  });

  it('a code on the other channel, or with another state, is not taken', async () => {
    const abort = new AbortController();
    const flow = microsoftOAuthService.connectWithPopup({}, { signal: abort.signal });
    await flush();
    announceGmailOAuthCode('x', 'm1', vi.fn());
    microsoftHandoff.announceCode('x', 'other', vi.fn());
    await flush();
    expect(calls('/api/oauth/microsoft/callback')).toHaveLength(0);
    abort.abort();
    await expect(flow).resolves.toMatchObject({ ok: false, kind: 'cancelled' });
    expect(opened.close).toHaveBeenCalled();
  });

  it('a refusal in the pop-up ends the flow at once with its own text', async () => {
    const flow = microsoftOAuthService.connectWithPopup({});
    await flush();
    microsoftHandoff.announceError('m1', 'admin_approval');
    await expect(flow).resolves.toMatchObject({ ok: false, kind: 'admin_approval' });
  });

  it('a blocked pop-up, a storage that cannot be written and a foreign address fail closed', async () => {
    vi.mocked(window.open).mockReturnValueOnce(null);
    await expect(microsoftOAuthService.connectWithPopup({})).resolves.toMatchObject({
      kind: 'popup_blocked',
    });
    opened.sessionStorage.setItem.mockImplementation(() => {
      throw new Error('blocked');
    });
    await expect(microsoftOAuthService.connectWithPopup({})).resolves.toMatchObject({
      kind: 'popup_blocked',
    });
    expect(post).not.toHaveBeenCalled();
    opened = popup();
    post.mockResolvedValueOnce({
      data: { success: true, data: { authUrl: 'https://evil.example/?state=m1' } },
    });
    await expect(microsoftOAuthService.connectWithPopup({})).resolves.toMatchObject({
      kind: 'failed',
    });
    expect(opened.location.href).toBe('');
  });

  it('no code, state or token reaches the log or the console, whatever fails', async () => {
    const consoles = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation(() => undefined)
    );
    post.mockImplementation((url: string) =>
      url.endsWith('/authorize')
        ? Promise.resolve({ data: { success: true, data: { authUrl: AUTH } } })
        : Promise.reject(
            Object.assign(new Error('timeout'), {
              code: 'ECONNABORTED',
              config: { data: '{"code":"secret-code"}' },
            })
          )
    );
    const flow = microsoftOAuthService.connectWithPopup({});
    await flush();
    microsoftHandoff.announceCode('secret-code', 'm1', vi.fn());
    await expect(flow).resolves.toMatchObject({ ok: false, kind: 'no_answer' });
    const said = [logged, ...consoles].map((spy) => JSON.stringify(spy.mock.calls)).join();
    expect(said).not.toMatch(/secret-code|m1/);
  });
});

describe('Microsoft sign-in by full-page redirect', () => {
  const resume = { preConnectIds: [1], departmentIds: [2], defaultDepartmentId: 2 };

  const start = async () => {
    const assign = vi.fn();
    await microsoftOAuthService.redirectToOAuth({ bulkImportDays: 7 }, resume, assign);
    expect(assign).toHaveBeenCalledWith(AUTH);
  };

  it('keeps its own keys and finishes once, also when asked twice (StrictMode)', async () => {
    await start();
    expect(sessionStorage.getItem('gmail_oauth_pending_config')).toBeNull();
    sessionStorage.setItem('microsoft_oauth_payload', JSON.stringify({ code: 'c', state: 'm1' }));
    const [first, second] = await Promise.all([
      microsoftOAuthService.consumePendingRedirectResult(),
      microsoftOAuthService.consumePendingRedirectResult(),
    ]);
    expect(first).toMatchObject({ result: { ok: true }, resume });
    expect(second).toBeNull();
    expect(calls('/api/oauth/microsoft/callback')).toHaveLength(1);
    expect(sessionStorage.getItem('microsoft_oauth_payload')).toBeNull();
  });

  it('a Gmail payload is never used, and Gmail never uses a Microsoft one', async () => {
    await start();
    sessionStorage.setItem('gmail_oauth_payload', JSON.stringify({ code: 'g', state: 's' }));
    expect(await microsoftOAuthService.consumePendingRedirectResult()).toBeNull();
    expect(calls('/api/oauth/microsoft/callback')).toHaveLength(0);
    sessionStorage.clear();
    sessionStorage.setItem('gmail_oauth_pending_config', JSON.stringify({ redirectUri: 'x' }));
    sessionStorage.setItem('microsoft_oauth_payload', JSON.stringify({ code: 'm', state: 's' }));
    expect(await gmailOAuthService.consumePendingRedirectResult()).toBeNull();
    expect(post.mock.calls.filter(([url]) => url.endsWith('/callback'))).toHaveLength(0);
  });

  it('a refused start says why and leaves nothing behind', async () => {
    post.mockRejectedValueOnce(refused(503, 'MICROSOFT_OAUTH_NOT_CONFIGURED'));
    const result = await microsoftOAuthService.redirectToOAuth({}, resume, vi.fn());
    expect(result).toMatchObject({ ok: false, kind: 'not_configured' });
    expect(microsoftOAuthService.hasPendingRedirectResult()).toBe(false);
  });
});

describe('what each refusal says', () => {
  it.each([
    ['access_denied', '', 'denied'],
    ['access_denied', 'AADSTS65004: User declined to consent', 'denied'],
    ['access_denied', 'AADSTS90094: an administrator must grant', 'admin_approval'],
    ['access_denied', 'AADSTS65001: The user or administrator has not consented', 'admin_approval'],
    ['invalid_client', 'AADSTS90094', 'admin_approval'],
    ['consent_required', '', 'admin_approval'],
    ['interaction_required', '', 'interaction'],
    ['interaction_required', 'AADSTS90094', 'admin_approval'],
    ['access_denied', 'Admin approval is required', 'admin_approval'],
    ['temporarily_unavailable', '', 'temporary'],
    ['server_error', '', 'temporary'],
    ['something_else', 'raw words', 'failed'],
  ])('Microsoft sent %s / %s → %s', (error, description, kind) => {
    expect(classifyMicrosoftReturn(error, description)).toBe(kind);
  });

  it.each([
    [409, 'MICROSOFT_WRONG_ACCOUNT', 'wrong_account', /server words/],
    [403, 'PLAN_CHANNEL_LIMIT', 'limit', /no room for another mailbox/],
    [409, 'MAILBOX_ALREADY_CONNECTED', 'already_connected', /already connected to this workspace/],
    [409, 'MAILBOX_IN_OTHER_WORKSPACE', 'other_workspace', /in use in another workspace/],
    [409, 'MAILBOX_TRIAL_USED', 'trial_used', /already had a free trial/],
    [400, 'MICROSOFT_IMAP_OFF', 'imap_off', /server words/],
    [503, 'MICROSOFT_TEMPORARY', 'temporary', /not answering/],
    [503, 'MICROSOFT_OAUTH_NOT_CONFIGURED', 'not_configured', /not set up/],
    [400, 'MICROSOFT_STATE_INVALID', 'expired', /too old or was already used/],
    [400, 'MICROSOFT_SIGN_IN_FAILED', 'expired', /too old or was already used/],
    [400, 'MICROSOFT_SCOPES_MISSING', 'permissions', /every permission/],
    [400, 'MICROSOFT_NO_REFRESH_TOKEN', 'permissions', /every permission/],
    [400, 'MICROSOFT_NO_MAILBOX', 'no_mailbox', /has no mailbox/],
    [403, 'PERMISSION_DENIED', 'no_permission', /not allowed to connect/],
    [403, undefined, 'no_permission', /not allowed to connect/],
    [403, 'HIPAA_MODE_BLOCKED', 'hipaa_off', /Off in HIPAA mode/],
    [404, undefined, 'not_found', /no longer in this workspace/],
    [500, undefined, 'unclear', /Check the list/],
    [503, undefined, 'unclear', /Check the list/],
    [400, 'VALIDATION_FAILED', 'failed', /Nothing was saved/],
    [504, undefined, 'no_answer', /took too long/],
    [undefined, undefined, 'no_answer', /took too long/],
  ])('%s %s → %s', (status, code, kind, text) => {
    const failure = microsoftFailure(
      status === undefined ? new Error('Network Error') : refused(status, code)
    );
    expect(failure.kind).toBe(kind);
    expect(failure.text).toMatch(text);
  });

  it('every kind has a text of its own, and only proven ones say nothing was saved', () => {
    expect(MICROSOFT_FAILURE_KINDS.length).toBeGreaterThanOrEqual(20);
    const texts = MICROSOFT_FAILURE_KINDS.map((kind) => microsoftFailure(null, kind).text);
    expect(new Set(texts).size).toBe(texts.length);
    for (const kind of ['unclear', 'no_answer'] as const)
      expect(microsoftFailure(null, kind).text).not.toMatch(/nothing was/i);
  });
});

describe('a browser without BroadcastChannel', () => {
  it('announces nothing and does not fail', () => {
    vi.stubGlobal('BroadcastChannel', undefined);
    try {
      expect(microsoftHandoff.announceCode('c', 's', vi.fn())).toBeNull();
      expect(() => microsoftHandoff.announceError('s', 'denied')).not.toThrow();
      expect(() => microsoftHandoff.listen(vi.fn(), vi.fn()).acknowledge('s')).not.toThrow();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('a left-over full-page sign-in', () => {
  it('is not pending until a code came back too', () => {
    sessionStorage.setItem('microsoft_oauth_pending_config', '{}');
    expect(microsoftOAuthService.hasPendingRedirectResult()).toBe(false);
    sessionStorage.setItem('microsoft_oauth_payload', '{}');
    expect(microsoftOAuthService.hasPendingRedirectResult()).toBe(true);
  });
});
