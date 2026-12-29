/** HIPAA mode on single screens, each beside its "off" check. Invented data. */
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useHipaaModeStore } from '@/stores/hipaaModeStore';

const get = vi.hoisted(() => vi.fn((..._args: unknown[]) => new Promise<unknown>(() => {})));
const post = vi.hoisted(() => vi.fn((..._args: unknown[]) => new Promise<unknown>(() => {})));
vi.mock('@/lib/api-client', () => ({
  apiClient: { get, post },
  ensureFreshSession: () => Promise.resolve(true),
}));

const { TrackingPage } = await import('../TrackingPage');
const { OAuthCallbackPage } = await import('../OAuthCallbackPage');
const { CustomApiLookupPage } = await import('../CustomApiLookupPage');
const { CustomApiTemplatePage } = await import('../CustomApiTemplatePage');
const { AiChoiceStep } = await import('@/components/onboarding/steps/AiChoiceStep');

const OFF = /Off in HIPAA mode/;
const hipaa = (on: boolean) => useHipaaModeStore.setState({ hipaaMode: on, settled: true });
const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const show = (element: ReactElement, path = '/') =>
  render(
    <QueryClientProvider client={client()}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/t/:trackingId" element={element} />
          <Route path="/c/:connectionId/:lookupId" element={element} />
          <Route path="*" element={element} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
beforeEach(() => {
  get.mockClear();
  post.mockClear();
  sessionStorage.clear();
});
afterEach(() => {
  useHipaaModeStore.setState({ hipaaMode: false, settled: false });
  vi.restoreAllMocks();
});

describe.each([true, false])('HIPAA mode %s', (on) => {
  beforeEach(() => hipaa(on));

  it('public tracking page', () => {
    show(<TrackingPage />, '/t/ABC?t=tok&token=tok');
    if (on) expect(screen.getByText(OFF)).toBeInTheDocument();
    else expect(screen.queryByText(OFF)).toBeNull();
    expect(get.mock.calls.length > 0).toBe(!on);
  });
  it('Gmail return page', () => {
    sessionStorage.setItem('gmail_oauth_probe', '1');
    show(<OAuthCallbackPage />, '/oauth/gmail/callback?code=c&state=s');
    expect(screen.queryAllByText(OFF).length > 0).toBe(on);
  });
  it.each([
    ['lookup', <CustomApiLookupPage key="a" />],
    ['template', <CustomApiTemplatePage key="b" />],
  ])('custom API %s page', (_name, page) => {
    show(page, '/c/1/2');
    expect(screen.queryAllByText(OFF).length > 0).toBe(on);
  });
  it('onboarding: our AI', () => {
    show(<AiChoiceStep value={undefined} onChoose={vi.fn()} managedAvailable />);
    expect(screen.queryAllByText(OFF).length > 0).toBe(on);
  });
});

it('on: the Gmail return page forgets a half-finished sign-in', () => {
  hipaa(true);
  sessionStorage.setItem('gmail_oauth_pending_config', '{}');
  const clear = vi.spyOn(Storage.prototype, 'removeItem');
  show(<OAuthCallbackPage />, '/oauth/gmail/callback?code=c&state=s');
  expect(clear).toHaveBeenCalledTimes(2);
});
