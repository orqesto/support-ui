import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useHipaaModeStore } from '@/stores/hipaaModeStore';

const post = vi.hoisted(() => vi.fn((..._args: unknown[]) => new Promise<unknown>(() => {})));
const get = vi.hoisted(() => vi.fn((..._args: unknown[]) => new Promise<unknown>(() => {})));
vi.mock('@/lib/api-client', () => ({ apiClient: { get, post } }));
beforeEach(() => {
  get.mockClear();
  post.mockClear();
});
const { gmailOAuthService } = await import('../gmail-oauth.service');

afterEach(() => {
  useHipaaModeStore.setState({ hipaaMode: false, settled: false });
  vi.restoreAllMocks();
});
describe.each([true, false])('HIPAA mode %s', (on) => {
  beforeEach(() => useHipaaModeStore.setState({ hipaaMode: on, settled: true }));
  it('Gmail sign-in from any button', async () => {
    const opened = vi.spyOn(window, 'open').mockReturnValue(null);
    const popup = await gmailOAuthService.connectWithPopup({} as never);
    expect(popup.error).toBe(on ? 'Off in HIPAA mode' : 'POPUP_BLOCKED');
    expect(opened).toHaveBeenCalledTimes(on ? 0 : 1);
    const redirect = gmailOAuthService.redirectToOAuth({} as never);
    if (on) expect((await redirect).error).toBe('Off in HIPAA mode');
    expect(get).toHaveBeenCalledTimes(on ? 0 : 1);
  });
  it('a sign-in that came back by redirect is dropped', async () => {
    sessionStorage.setItem(
      'gmail_oauth_pending_config',
      '{"config":{},"redirectUri":"https://x.example"}'
    );
    sessionStorage.setItem('gmail_oauth_payload', '{"code":"c","state":"s"}');
    const result = gmailOAuthService.consumePendingRedirectResult();
    if (on) expect((await result)?.error).toBe('Off in HIPAA mode');
    expect(post).toHaveBeenCalledTimes(on ? 0 : 1);
  });
});
