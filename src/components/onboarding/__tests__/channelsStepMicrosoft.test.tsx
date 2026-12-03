import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider } from '@/contexts/ThemeContext';

const mocks = vi.hoisted(() => ({
  getAll: vi.fn<() => Promise<unknown>>(),
  getConfig: vi.fn<() => Promise<unknown>>(),
  consume: vi.fn<() => Promise<unknown>>(),
  connect: vi.fn<() => Promise<unknown>>(),
}));
vi.mock('@/services/integrations.service', () => ({
  integrationsService: { getAll: mocks.getAll, countImapMessages: vi.fn(), update: vi.fn() },
}));
vi.mock('@/features/settings/services/microsoft-oauth.service', () => ({
  microsoftOAuthService: {
    getConfig: mocks.getConfig,
    hasPendingRedirectResult: () =>
      sessionStorage.getItem('microsoft_oauth_pending_config') !== null &&
      sessionStorage.getItem('microsoft_oauth_payload') !== null,
    connectWithPopup: mocks.connect,
    consumePendingRedirectResult: mocks.consume,
  },
}));
vi.mock('@/features/settings/hooks/useGmailOAuthAvailability', () => ({
  useGmailOAuthAvailability: () => false,
}));
vi.mock('@/features/settings/hooks/useCreateSourceDepartments', () => ({
  useCreateSourceDepartments: () => ({
    departments: [], loading: false, selectedIds: [1], setSelectedIds: vi.fn(), setDefaultId: vi.fn(),
  }),
}));
import { useMicrosoftConnectStore } from '@/features/settings';
import { ChannelsStep } from '../steps/ChannelsStep';

const mailbox = {
  id: 5, name: 'help@example.com', type: 'email', enabled: true, mailboxAddress: 'help@example.com',
  config: { email: { user: 'help@example.com', oauth: { provider: 'microsoft', address: 'help@example.com' } } },
};
const show = async (onConnectedChange = vi.fn()) => {
  render(<ThemeProvider><ChannelsStep onConnectedChange={onConnectedChange} /></ThemeProvider>);
  await waitFor(() => expect(screen.queryByText('Loading…')).toBeNull());
};

describe('onboarding: Microsoft 365', () => {
  beforeEach(() => {
    sessionStorage.clear();
    useMicrosoftConnectStore.getState().reset();
    mocks.getAll.mockResolvedValue({ success: true, data: [] });
    mocks.getConfig.mockResolvedValue({ available: true });
    mocks.consume.mockResolvedValue(null);
  });

  it('is offered beside Email on a plan without Gmail', async () => {
    await show();
    fireEvent.click(await screen.findByRole('button', { name: /^Microsoft 365/ }));
    expect(screen.getByRole('button', { name: 'Add Microsoft 365' })).toBeInTheDocument();
  });

  it.each([
    ['false', () => Promise.resolve({ available: false })],
    ['unknown', () => new Promise(() => undefined)],
    ['an error', () => Promise.reject(new Error('404'))],
  ])('is hidden when available is %s', async (_name, config) => {
    mocks.getConfig.mockImplementation(config);
    await show();
    expect(screen.queryByText('Microsoft 365')).toBeNull();
  });

  it('counts the mailbox under Microsoft 365, not under IMAP', async () => {
    mocks.getAll.mockResolvedValue({ success: true, data: [mailbox] });
    await show();
    expect(screen.getByRole('button', { name: /^Microsoft 365.*1 connected/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Email \(IMAP\).*Not connected/ })).toBeInTheDocument();
  });

  it('back from Microsoft: its row is open, also beside a stale Gmail redirect', async () => {
    sessionStorage.setItem('microsoft_oauth_pending_config', '{}');
    sessionStorage.setItem('microsoft_oauth_payload', '{}');
    sessionStorage.setItem('gmail_oauth_pending_config', '{}');
    await show();
    await waitFor(() => expect(mocks.consume).toHaveBeenCalled());
    expect(await screen.findByText(/No Microsoft 365 accounts connected/)).toBeInTheDocument();
  });

  it('a left-over sign-in without a code does not show a hidden option', async () => {
    mocks.getConfig.mockResolvedValue({ available: false });
    sessionStorage.setItem('microsoft_oauth_pending_config', '{}');
    await show();
    expect(screen.queryByText('Microsoft 365')).toBeNull();
  });

  it('closing the row during the sign-in keeps the result', async () => {
    let finish: (value: unknown) => void = () => undefined;
    mocks.connect.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    await show();
    const rowButton = await screen.findByRole('button', { name: /^Microsoft 365/ });
    fireEvent.click(rowButton);
    fireEvent.click(screen.getByRole('button', { name: 'Add Microsoft 365' }));
    fireEvent.click(screen.getByRole('button', { name: 'Connect with Microsoft' }));
    fireEvent.click(rowButton);
    finish({ ok: false, kind: 'imap_off', text: 'IMAP is off.' });
    expect(await screen.findByText('IMAP is off.')).toBeInTheDocument();
  });

  it('counts a new mailbox that the list leaves out while another team is selected', async () => {
    const fresh = {
      ...mailbox, enabled: false, lastCheckAt: null,
      config: { email: { ...mailbox.config.email, startPaused: true } },
    };
    const changed = vi.fn();
    await show(changed);
    expect(changed).toHaveBeenLastCalledWith(false);
    act(() => useMicrosoftConnectStore.setState({ organizationId: null, connectedRow: fresh as never }));
    expect(
      screen.getByRole('button', { name: /^Microsoft 365.*1 not syncing — open to review/ })
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Email \(IMAP\).*Not connected/ })).toBeInTheDocument();
    expect(changed).toHaveBeenLastCalledWith(true);
  });

  it('counts it once when the list has it, and never one of another workspace', async () => {
    mocks.getAll.mockResolvedValue({ success: true, data: [mailbox] });
    await show();
    act(() => useMicrosoftConnectStore.setState({ organizationId: null, connectedRow: mailbox as never }));
    expect(screen.getByRole('button', { name: /^Microsoft 365.*1 connected/ })).toBeInTheDocument();
    act(() =>
      useMicrosoftConnectStore.setState({ organizationId: 77, connectedRow: { ...mailbox, id: 9 } as never })
    );
    expect(screen.getByRole('button', { name: /^Microsoft 365.*1 connected/ })).toBeInTheDocument();
  });
});
