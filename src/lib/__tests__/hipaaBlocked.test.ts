import { beforeEach, describe, expect, it, vi } from 'vitest';

const toastError = vi.fn<(...args: unknown[]) => void>();
vi.mock('@/lib/toast', () => ({ toast: { error: (...args: unknown[]) => toastError(...args) } }));
const logout = vi.fn();
vi.mock('@/stores/authStore', () => ({
  useAuthStore: Object.assign(() => null, {
    getState: () => ({ logout, selectedOrganizationId: 1 }),
    subscribe: () => () => undefined,
  }),
}));

const { handleResponseError } = await import('../api-client');
const { apiErrorMessage } = await import('../apiError');
const { formatError, getApiErrorMessage } = await import('../errorMessages');
const { isHipaaBlocked } = await import('../hipaa');
const { isHipaaBlockedType } = await import('@/components/shared/HipaaOffNote');

const refusal = (method: string, over: Record<string, unknown> = {}) => ({
  response: {
    status: 403,
    data: { success: false, error: 'Off in HIPAA mode', code: 'HIPAA_MODE_BLOCKED', ...over },
  },
  config: { method, url: '/api/x' },
});
const reject = (error: unknown) =>
  handleResponseError(error).then(
    () => null,
    (err: unknown) => err as Error
  );

beforeEach(() => {
  toastError.mockClear();
  logout.mockClear();
});

describe('a 403 HIPAA_MODE_BLOCKED', () => {
  it('shows the one clear message, keeps the session and hands the same words on', async () => {
    const error = await reject(refusal('post'));
    expect(toastError).toHaveBeenCalledWith('Off in HIPAA mode', { id: 'hipaa' });
    expect(logout).not.toHaveBeenCalled();
    expect(window.location.pathname).not.toBe('/login');
    expect(error?.message).toBe('Off in HIPAA mode');
    expect(isHipaaBlocked(error)).toBe(true);
    expect(getApiErrorMessage(error)).toBe('Off in HIPAA mode');
    expect(apiErrorMessage(error, 'generic')).toBe('Off in HIPAA mode');
    expect(formatError('send reply', error)).toBe("Couldn't send reply: Off in HIPAA mode");
  });

  it('many refused calls share one message (one id), not a pile of them', async () => {
    await reject(refusal('get'));
    await reject(refusal('get'));
    expect(toastError.mock.calls.length).toBeGreaterThan(0);
    for (const call of toastError.mock.calls) expect(call[1]).toEqual({ id: 'hipaa' });
  });

  it('control: another 403 keeps its own words and shows no message', async () => {
    const error = await reject(refusal('post', { error: 'No access', code: 'FORBIDDEN' }));
    expect(toastError).not.toHaveBeenCalled();
    expect(isHipaaBlocked(error)).toBe(false);
  });

  it('control: the code on another status is not a refusal of HIPAA mode', async () => {
    await reject({
      ...refusal('post'),
      response: { status: 500, data: refusal('post').response.data },
    });
    expect(toastError).not.toHaveBeenCalled();
  });

  it('names the blocked connection types, and mail is not one of them', () => {
    const blocked = ['slack', 'telegram', 'whatsapp', 'gmail', 'jira', 'confluence', 'Gmail'];
    expect(blocked.every((type) => isHipaaBlockedType(type))).toBe(true);
    expect(['email', 'bedrock', '', null, undefined].some((type) => isHipaaBlockedType(type))).toBe(
      false
    );
  });
});
