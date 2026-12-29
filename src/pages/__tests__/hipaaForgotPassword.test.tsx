/** Password reset waits at most 3 s for the server's HIPAA mode, then works as with the mode off. */
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@marsidev/react-turnstile', () => ({
  Turnstile: ({ onSuccess }: { onSuccess: (token: string) => void }) => (
    <button type="button" data-testid="widget" onClick={() => onSuccess('token')} />
  ),
}));
const get = vi.hoisted(() => vi.fn<() => Promise<unknown>>());
vi.mock('@/lib/api-client', () => ({ apiClient: { get } }));
vi.mock('@/services/auth.service', () => ({ authService: { forgotPassword: vi.fn() } }));
const { ForgotPasswordPage } = await import('../ForgotPasswordPage');
const { HipaaModeReader } = await import('@/hooks/useHipaaMode');
const { useHipaaModeStore } = await import('@/stores/hipaaModeStore');

const answer = (hipaaMode: boolean) => ({ data: { version: '1', deployment: { hipaaMode } } });
const later = <T,>(ms: number, value: T): Promise<T> =>
  new Promise((resolve) => {
    setTimeout(() => resolve(value), ms);
  });
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const widget = () => screen.queryByTestId('widget');
const submit = () => screen.getByRole('button', { name: /Send reset link/i });
const open = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <HipaaModeReader />
      <MemoryRouter>
        <ForgotPasswordPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
const passTheCheck = () => act(() => widget()?.click());

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'site-key');
  get.mockReset();
  useHipaaModeStore.setState({ hipaaMode: false, settled: false });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  useHipaaModeStore.setState({ hipaaMode: false, settled: false });
});

describe('password reset and the mode', () => {
  it('slow (never answers): nothing for 3 s, then the bot check, and the button works with it', async () => {
    get.mockReturnValue(new Promise(() => undefined));
    open();
    await wait(2_900);
    expect(widget()).toBeNull();
    await wait(100);
    expect(widget()).not.toBeNull();
    expect(submit()).toBeInactive();
    passTheCheck();
    expect(submit()).not.toBeInactive();
  });

  it('failed: the bot check as soon as the call has failed for good, before 3 s', async () => {
    get.mockRejectedValue(new Error('down'));
    open();
    await wait(1_500);
    expect(widget()).not.toBeNull();
    passTheCheck();
    expect(submit()).not.toBeInactive();
  });

  it('answered off: the bot check at once; the button needs its token', async () => {
    get.mockResolvedValue(answer(false));
    open();
    await wait(50);
    expect(widget()).not.toBeNull();
    expect(submit()).toBeInactive();
    passTheCheck();
    expect(submit()).not.toBeInactive();
  });

  it('answered on: never a bot check, and the button works without a token', async () => {
    get.mockResolvedValue(answer(true));
    open();
    await wait(50);
    expect(submit()).not.toBeInactive();
    await wait(10_000);
    expect(widget()).toBeNull();
    expect(submit()).not.toBeInactive();
  });

  it('on after the 3 s: the bot check goes away and the button works without a token', async () => {
    get.mockReturnValue(later(5_000, answer(true)));
    open();
    await wait(3_100);
    expect(widget()).not.toBeNull();
    expect(submit()).toBeInactive();
    await wait(2_000);
    expect(widget()).toBeNull();
    expect(submit()).not.toBeInactive();
  });
});
