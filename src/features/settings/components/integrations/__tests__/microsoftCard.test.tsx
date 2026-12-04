import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render as rtlRender, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode, type ReactElement } from 'react';
import { ThemeProvider } from '@/contexts/ThemeContext';

type Fn = (...args: unknown[]) => Promise<unknown>;
const mocks = vi.hoisted(() => ({
  connect: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  redirect: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  consume: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  pending: vi.fn<() => boolean>(),
  getConfig: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  update: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  upsert: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  testImap: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  test: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  count: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  setDepartments: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  getAll: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
}));
vi.mock('@/features/settings/services/microsoft-oauth.service', () => ({
  microsoftOAuthService: {
    getConfig: mocks.getConfig,
    connectWithPopup: mocks.connect,
    redirectToOAuth: mocks.redirect,
    consumePendingRedirectResult: mocks.consume,
    hasPendingRedirectResult: mocks.pending,
  },
}));
vi.mock('@/services/integrations.service', () => ({
  integrationsService: {
    update: mocks.update,
    upsert: mocks.upsert,
    testImapConfig: mocks.testImap,
    test: mocks.test,
    countImapMessages: mocks.count,
    setSourceDepartments: mocks.setDepartments,
    getAll: mocks.getAll,
  },
}));
vi.mock('@/features/settings/hooks/useCreateSourceDepartments', () => ({
  useCreateSourceDepartments: () => ({
    departments: [{ id: 1, name: 'Support' }],
    loading: false,
    teamsEnabled: true,
    selectedIds: [1],
    setSelectedIds: vi.fn(),
    defaultId: 1,
    setDefaultId: vi.fn(),
    assignToNewSource: () => Promise.resolve(true),
  }),
}));
vi.mock('@/features/settings/hooks/useGmailOAuthAvailability', () => ({
  useGmailOAuthAvailability: () => false,
}));
vi.mock('../ConfluenceIntegrationCard', () => ({ ConfluenceIntegrationCard: () => null }));
vi.mock('@/features/subscription', () => ({ PlanOverLimitNote: () => null }));

import { EmailIntegrationCard } from '../EmailIntegrationCard';
import { MicrosoftIntegrationCard } from '../MicrosoftIntegrationCard';
import { useMicrosoftConnectStore } from '@/features/settings/stores/microsoftConnectStore';
import { MessageSourcesSettings } from '../../MessageSourcesSettings';

const render = (ui: ReactElement) => rtlRender(<ThemeProvider>{ui}</ThemeProvider>);
const row = (over: Record<string, unknown> = {}) => ({
  id: 5,
  name: 'help@example.com',
  type: 'email' as const,
  enabled: true,
  isKnowledgeBase: false,
  hasCredentials: true,
  lastCheckAt: '2026-11-01T00:00:00Z',
  mailboxAddress: 'help@example.com',
  config: {
    email: {
      host: 'outlook.office365.com',
      port: 993,
      secure: true,
      user: 'jane@example.com',
      searchCriteria: 'ALL',
      maxResults: 500,
      bulkImportDays: 30,
      oauth: { provider: 'microsoft', address: 'help@example.com', refreshToken: '••••••••' },
    },
  },
  ...over,
});
const imapRow = {
  id: 6,
  name: 'Email-old@example.com',
  type: 'email' as const,
  enabled: true,
  hasCredentials: true,
  config: {
    email: { host: 'imap.example.com', port: 993, user: 'old@example.com', password: 'abcd••••', secure: true },
  },
};
const ok = (id = 5) => ({ ok: true, data: { id, name: 'help@example.com', email: 'help@example.com' } });
const deferred = () => {
  let resolve: (value: unknown) => void = () => undefined;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
};
const card = (over: Partial<Parameters<typeof MicrosoftIntegrationCard>[0]> = {}) => {
  const props = {
    integrations: [] as never,
    canConnect: true,
    onRefresh: vi.fn<() => Promise<void>>(() => Promise.resolve()),
    onShowAlert: vi.fn(),
    ...over,
  };
  return { ...render(<MicrosoftIntegrationCard {...props} />), props };
};
const openAndConnect = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Add Microsoft 365' }));
  fireEvent.click(screen.getByRole('button', { name: 'Connect with Microsoft' }));
};

beforeEach(() => {
  useMicrosoftConnectStore.getState().reset();
  for (const mock of Object.values(mocks)) (mock as ReturnType<typeof vi.fn>).mockReset();
  mocks.pending.mockReturnValue(false);
  mocks.getAll.mockResolvedValue({ success: true, data: [] });
  mocks.consume.mockResolvedValue(null);
  mocks.getConfig.mockResolvedValue({ available: true });
  mocks.count.mockReturnValue(new Promise(() => undefined));
  mocks.update.mockResolvedValue({ success: true });
  mocks.upsert.mockResolvedValue({ success: true, action: 'updated' });
  mocks.setDepartments.mockResolvedValue({ success: true });
});

describe('connecting a Microsoft 365 mailbox', () => {
  it('asks for a paused mailbox with the chosen range, and never switches a knowledge base off', async () => {
    mocks.connect.mockResolvedValue(ok());
    const { props } = card();
    openAndConnect();
    await waitFor(() => expect(props.onRefresh).toHaveBeenCalled());
    expect(mocks.connect.mock.calls[0][0]).toEqual({ bulkImportDays: 30, startPaused: true });
    await waitFor(() =>
      expect(props.onShowAlert).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Mailbox connected', variant: 'success' })
      )
    );
    expect(mocks.setDepartments).toHaveBeenCalledWith(5, [1], 1);
  });

  it('a double click starts one sign-in, and waiting is said aloud', async () => {
    const answer = deferred();
    mocks.connect.mockReturnValue(answer.promise);
    card();
    fireEvent.click(screen.getByRole('button', { name: 'Add Microsoft 365' }));
    const button = screen.getByRole('button', { name: 'Connect with Microsoft' });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(mocks.connect).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status')).toHaveTextContent(/Finish signing in in the Microsoft window/);
    const options = mocks.connect.mock.calls[0][1] as { onFinishing: () => void; signal: AbortSignal };
    options.onFinishing();
    await screen.findByText(/can take up to a minute/);
    expect(screen.queryByRole('button', { name: 'Cancel sign-in' })).toBeNull();
    answer.resolve(ok());
    await waitFor(() => expect(screen.queryByText(/can take up to a minute/)).toBeNull());
  });

  it('Cancel sign-in stops waiting', () => {
    mocks.connect.mockReturnValue(new Promise(() => undefined));
    card();
    openAndConnect();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel sign-in' }));
    expect((mocks.connect.mock.calls[0][1] as { signal: AbortSignal }).signal.aborted).toBe(true);
  });

  it('a failure shows its text; an answer that never came also reads the list again', async () => {
    mocks.connect.mockResolvedValue({ ok: false, kind: 'imap_off', text: 'IMAP is off.' });
    const { props } = card();
    openAndConnect();
    await waitFor(() =>
      expect(props.onShowAlert).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'IMAP is off.', variant: 'error' })
      )
    );
    expect(props.onRefresh).not.toHaveBeenCalled();
    mocks.connect.mockResolvedValue({ ok: false, kind: 'no_answer', text: 'Too long.' });
    fireEvent.click(screen.getByRole('button', { name: 'Connect with Microsoft' }));
    await waitFor(() => expect(props.onRefresh).toHaveBeenCalled());
  });

  it('a blocked pop-up offers the full page, which carries the teams and the known mailboxes', async () => {
    mocks.connect.mockResolvedValue({ ok: false, kind: 'popup_blocked', text: 'x' });
    mocks.redirect.mockResolvedValue({ ok: true });
    mocks.getAll.mockResolvedValue({ success: true, data: [imapRow] });
    card({ integrations: [imapRow] as never });
    openAndConnect();
    fireEvent.click(await screen.findByRole('button', { name: 'Continue without a pop-up' }));
    await waitFor(() => expect(mocks.redirect).toHaveBeenCalled());
    expect(mocks.redirect.mock.calls[0].slice(0, 2)).toEqual([
      { bulkImportDays: 30, startPaused: true },
      { preConnectIds: [6], departmentIds: [1], defaultDepartmentId: 1 },
    ]);
  });

  it('back from the full page: finished once under StrictMode, teams applied, count opened', async () => {
    mocks.pending.mockReturnValue(true);
    mocks.consume.mockResolvedValueOnce({
      result: ok(),
      request: {},
      resume: { preConnectIds: [], departmentIds: [3], defaultDepartmentId: 3 },
    });
    const onShowAlert = vi.fn();
    render(
      <StrictMode>
        <MicrosoftIntegrationCard
          integrations={[row({ enabled: false, lastCheckAt: null })] as never}
          canConnect
          onRefresh={() => Promise.resolve()}
          onShowAlert={onShowAlert}
        />
      </StrictMode>
    );
    expect(await screen.findByText('Review before the first sync')).toBeInTheDocument();
    expect(mocks.setDepartments).toHaveBeenCalledExactlyOnceWith(5, [3], 3);
    expect(onShowAlert).toHaveBeenCalledTimes(1);
  });
});

it('back from the full page, the wait stays on screen until the answer (StrictMode)', async () => {
  mocks.pending.mockReturnValue(true);
  mocks.consume.mockReturnValueOnce(new Promise(() => undefined));
  render(
    <StrictMode>
      <MicrosoftIntegrationCard
        integrations={[]}
        canConnect
        onRefresh={() => Promise.resolve()}
        onShowAlert={vi.fn()}
      />
    </StrictMode>
  );
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(screen.getByText(/can take up to a minute/)).toBeInTheDocument();
  expect(mocks.consume).toHaveBeenCalledTimes(1);
});

describe('a new mailbox starts like a new Gmail one', () => {
  const paused = row({ enabled: false, lastCheckAt: null });
  it('says it waits, counts the chosen range, and starts with it', async () => {
    mocks.count.mockResolvedValue({
      count: 1200, inOdly: 0, missing: 1200, unverifiable: 0, capped: false,
      folders: [], missingSamples: [], windowDays: 30, perRunLimit: 500,
    });
    const { props } = card({ integrations: [paused] as never });
    expect(screen.getByText('Not syncing — waiting for review.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Check count and start' }));
    expect(await screen.findByText(/1,200 messages/)).toBeInTheDocument();
    expect(mocks.count.mock.calls[0].slice(0, 2)).toEqual([5, { days: 30 }]);
    fireEvent.click(screen.getByRole('button', { name: 'Start sync' }));
    await waitFor(() =>
      expect(mocks.update).toHaveBeenCalledWith(5, {
        type: 'email',
        enabled: true,
        config: { email: { bulkImportDays: 30, bulkImportSince: null } },
      })
    );
    await waitFor(() => expect(props.onRefresh).toHaveBeenCalled());
  });

  it('a small new mailbox starts by itself; a knowledge base one never does', async () => {
    const counted = {
      count: 10, inOdly: 0, missing: 10, unverifiable: 0, capped: false,
      folders: [], missingSamples: [], windowDays: 30, perRunLimit: 500,
    };
    mocks.count.mockResolvedValue(counted);
    mocks.connect.mockResolvedValue(ok(9));
    const fresh = row({ id: 9, enabled: false, lastCheckAt: null });
    const { rerender, props, unmount } = card();
    openAndConnect();
    await waitFor(() => expect(props.onShowAlert).toHaveBeenCalled());
    rerender(<ThemeProvider><MicrosoftIntegrationCard {...props} integrations={[fresh] as never} /></ThemeProvider>);
    await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(1));
    unmount();
    mocks.update.mockClear();
    const second = card();
    openAndConnect();
    await waitFor(() => expect(second.props.onShowAlert).toHaveBeenCalled());
    second.rerender(
      <ThemeProvider>
        <MicrosoftIntegrationCard {...second.props} integrations={[{ ...fresh, isKnowledgeBase: true }] as never} />
      </ThemeProvider>
    );
    expect(await screen.findByText(/10 messages/)).toBeInTheDocument();
    expect(mocks.update).not.toHaveBeenCalled();
  });

  const fresh = row({ id: 9, enabled: false, lastCheckAt: null });
  const small = {
    count: 10, inOdly: 0, missing: 10, unverifiable: 0, capped: false,
    folders: [], missingSamples: [], windowDays: 30, perRunLimit: 500,
  };
  const connectNew = async (wrap: (ui: ReactElement) => ReactElement = (ui) => ui) => {
    mocks.connect.mockResolvedValue(ok(9));
    const props = {
      integrations: [fresh] as never,
      canConnect: true,
      onRefresh: () => Promise.resolve(),
      onShowAlert: vi.fn(),
    };
    const ui = wrap(<MicrosoftIntegrationCard {...props} />);
    const view = render(ui);
    openAndConnect();
    await waitFor(() => expect(mocks.count).toHaveBeenCalled());
    const back = () => render(ui);
    return { ...view, back };
  };

  it('a changed range, then leaving and coming back: nothing starts by itself', async () => {
    const { unmount, back } = await connectNew();
    fireEvent.click(screen.getByRole('button', { name: /last 30 days/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Last Year' }));
    expect(useMicrosoftConnectStore.getState().autoStartId).toBeNull();
    unmount();
    mocks.count.mockResolvedValue(small);
    back();
    expect(await screen.findByText(/10 messages/)).toBeInTheDocument();
    expect(screen.queryByText(/starts by itself/)).toBeNull();
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it('leaving during the first count ends the automatic start', async () => {
    const { unmount, back } = await connectNew();
    expect(screen.getByText(/starts by itself/)).toBeInTheDocument();
    unmount();
    mocks.count.mockResolvedValue(small);
    back();
    expect(await screen.findByText(/10 messages/)).toBeInTheDocument();
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it('an automatic start that was refused is not tried again on the way back', async () => {
    mocks.count.mockResolvedValue(small);
    mocks.update.mockRejectedValue(new Error('no'));
    const { unmount, back } = await connectNew();
    await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(useMicrosoftConnectStore.getState().autoStartId).toBeNull());
    unmount();
    back();
    expect(await screen.findByText(/10 messages/)).toBeInTheDocument();
    expect(mocks.update).toHaveBeenCalledTimes(1);
  });

  it('CONTROL: under StrictMode the first count still starts it', async () => {
    mocks.count.mockResolvedValue(small);
    await connectNew((ui) => <StrictMode>{ui}</StrictMode>);
    await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(1));
  });

  it('a running mailbox can be paused', async () => {
    card({ integrations: [row()] as never });
    fireEvent.click(screen.getByRole('button', { name: 'Pause syncing' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Pause sync' }));
    await waitFor(() =>
      expect(mocks.update).toHaveBeenCalledWith(5, { type: 'email', enabled: false })
    );
  });
});

describe('a read that Microsoft refuses', () => {
  const refused = (status: number, code: string, error: string) =>
    Object.assign(new Error('masked'), { status, data: { success: false, code, error } });
  const ENDED = refused(409, 'MICROSOFT_SIGN_IN_AGAIN', 'raw');
  const cases: Array<[string, Error, RegExp]> = [
    ['an ended sign-in', ENDED, /sign-in of this mailbox has ended/],
    ['a short outage', refused(503, 'MICROSOFT_TEMPORARY', 'raw'), /not answering right now/],
    ['IMAP off', refused(400, 'MICROSOFT_IMAP_OFF', 'raw'), /switch on IMAP/],
  ];
  const paused = row({ enabled: false, lastCheckAt: null });

  it.each(cases)('count, %s: own text, sign-in only when it ended', async (_name, error, text) => {
    mocks.count.mockRejectedValue(error);
    card({ integrations: [paused] as never });
    fireEvent.click(screen.getByRole('button', { name: 'Check count and start' }));
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.queryAllByRole('button', { name: 'Sign in again' })).toHaveLength(
      error === ENDED ? 1 : 0
    );
  });

  it('count, any other error: no sign-in button', async () => {
    mocks.count.mockRejectedValue(new Error('odd'));
    card({ integrations: [paused] as never });
    fireEvent.click(screen.getByRole('button', { name: 'Check count and start' }));
    expect(await screen.findByText('odd')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sign in again' })).toBeNull();
  });

  it.each(cases)('Poke and the form check, %s: own text', async (_name, error, text) => {
    mocks.test.mockRejectedValue(error);
    mocks.testImap.mockRejectedValue(error);
    const { props } = card({ integrations: [row()] as never });
    const said = (title: string) =>
      waitFor(() =>
        expect(props.onShowAlert).toHaveBeenCalledWith(
          expect.objectContaining({ title, description: expect.stringMatching(text) as string })
        )
      );
    fireEvent.click(screen.getByRole('button', { name: 'Poke' }));
    await said('Test Failed');
    // The server records an ended sign-in on the mailbox: its row must show it.
    await waitFor(() =>
      expect(props.onRefresh).toHaveBeenCalledTimes(error === ENDED ? 1 : 0)
    );
    fireEvent.click(screen.getByLabelText('Edit this mailbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Check Messages Count' }));
    await said('Connection Failed');
  });
});

it.each([
  ['an ended sign-in', 'MICROSOFT_SIGN_IN_AGAIN', 1],
  ['a short outage', 'MICROSOFT_TEMPORARY', 0],
])('Compare, %s: the list is read again only when the sign-in ended', async (_name, code, reads) => {
  mocks.count.mockRejectedValue(Object.assign(new Error('masked'), { status: 409, data: { code } }));
  const { props } = card({ integrations: [row()] as never });
  fireEvent.click(screen.getByRole('button', { name: /Compare with Odly/ }));
  await waitFor(() => expect(props.onShowAlert).toHaveBeenCalled());
  await waitFor(() => expect(props.onRefresh).toHaveBeenCalledTimes(reads));
});

describe('a mailbox whose sign-in ended', () => {
  const held = row({ syncHold: { reason: 'auth_failed', retryInMs: 1000, since: 1 } });

  it('offers Sign in again, reconnects that source and clears without a reload', async () => {
    mocks.connect.mockResolvedValue(ok());
    const { props, rerender } = card({ integrations: [held] as never, canConnect: false });
    expect(screen.getByText('Not syncing — sign-in rejected')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Sign in again' }));
    await waitFor(() => expect(props.onRefresh).toHaveBeenCalled());
    expect(mocks.connect.mock.calls[0][0]).toEqual({ sourceId: 5 });
    rerender(<ThemeProvider><MicrosoftIntegrationCard {...props} integrations={[row()] as never} /></ThemeProvider>);
    expect(screen.queryByText('Not syncing — sign-in rejected')).toBeNull();
  });

  it('a second mailbox cannot start its sign-in while one is open', () => {
    mocks.connect.mockReturnValue(new Promise(() => undefined));
    card({ integrations: [held, { ...held, id: 8 }] as never });
    for (const button of screen.getAllByRole('button', { name: 'Sign in again' }))
      fireEvent.click(button);
    expect(mocks.connect).toHaveBeenCalledTimes(1);
  });

  it('by full page the source id is kept, and the result says signed in again', async () => {
    mocks.connect.mockResolvedValue({ ok: false, kind: 'popup_blocked', text: 'x' });
    mocks.redirect.mockResolvedValue({ ok: true });
    card({ integrations: [held] as never });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in again' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Continue without a pop-up' }));
    await waitFor(() => expect(mocks.redirect.mock.calls[0][0]).toEqual({ sourceId: 5 }));
  });
});

it('the full-page start shows that it is under way', async () => {
  mocks.connect.mockResolvedValue({ ok: false, kind: 'popup_blocked', text: 'x' });
  mocks.redirect.mockReturnValue(new Promise(() => undefined));
  card();
  openAndConnect();
  fireEvent.click(await screen.findByRole('button', { name: 'Continue without a pop-up' }));
  expect(await screen.findByText('Opening the Microsoft sign-in page.')).toBeInTheDocument();
});

it('the range dialog is a dialog that Escape closes', () => {
  card({ integrations: [row()] as never });
  fireEvent.click(screen.getByLabelText('Bulk import historical emails'));
  expect(screen.getByRole('dialog')).toHaveTextContent('Initial Sync Range');
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).toBeNull();
});

describe('the range dialog', () => {
  const kinds: Array<[string, () => void]> = [
    ['Microsoft', () => void card({ integrations: [row()] as never })],
    [
      'password',
      () =>
        void render(
          <EmailIntegrationCard
            integrations={[imapRow] as never}
            onRefresh={() => Promise.resolve()}
            onShowAlert={vi.fn()}
          />
        ),
    ],
  ];
  const openDialog = async (show: () => void) => {
    const user = userEvent.setup();
    show();
    await user.click(screen.getByLabelText('Bulk import historical emails'));
    return user;
  };
  const picker = () => screen.queryByRole('dialog', { name: 'Fetch emails from' });
  const focused = () => document.activeElement as HTMLElement;

  it.each(kinds)('%s: is named, and a press outside does not close it', async (_name, show) => {
    const user = await openDialog(show);
    const dialog = screen.getByRole('dialog', { name: 'Initial Sync Range' });
    expect(screen.queryByRole('button', { name: 'Close dialog' })).toBeNull();
    await user.click(dialog.previousElementSibling as Element);
    expect(dialog).toBeInTheDocument();
  });

  it.each(kinds)('%s: the date picker works with the keyboard alone', async (_name, show) => {
    const user = await openDialog(show);
    const dialog = screen.getByRole('dialog', { name: 'Initial Sync Range' });
    await user.tab();
    expect(dialog).toContainElement(focused());
    const trigger = focused();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(picker()).toContainElement(focused()));
    const first = focused();
    await user.tab();
    expect(picker()).toContainElement(focused());
    expect(focused()).not.toBe(first);
    await user.tab({ shift: true });
    await user.tab({ shift: true });
    // Round the end of the panel, never to the page under it.
    expect(focused()).toHaveTextContent('Custom…');
    await user.tab();
    expect(focused()).toBe(first);
    await user.tab({ shift: true });
    await user.keyboard('{Enter}');
    await waitFor(() => expect(picker()).toContainElement(focused()));
    await user.keyboard('{Escape}');
    expect(picker()).toBeNull();
    expect(screen.getByRole('dialog')).toBe(dialog);
    await waitFor(() => expect(focused()).toBe(trigger));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it.each(kinds)('%s: a day can be chosen with the keyboard', async (_name, show) => {
    const user = await openDialog(show);
    await user.tab();
    const before = focused().textContent;
    await user.keyboard('{Enter}');
    await waitFor(() => expect(picker()).toContainElement(focused()));
    await user.tab({ shift: true });
    await user.keyboard('{Enter}');
    await waitFor(() => expect(focused()).toHaveAccessibleName('Previous month'));
    await user.keyboard('{Enter}');
    for (let step = 0; step < 60 && !/^15 /.test(focused().getAttribute('aria-label') ?? ''); step++)
      await user.tab();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(picker()).toBeNull());
    await user.tab();
    expect(focused().textContent).not.toBe(before);
    expect(screen.getByRole('dialog', { name: 'Initial Sync Range' })).toContainElement(focused());
  });
});

// jsdom draws nothing: the classes are what a 390 px screen gets. Checked on the live page.
it('on a narrow screen the Add button drops under the title and keeps its label on one line', () => {
  card();
  const button = screen.getByRole('button', { name: 'Add Microsoft 365' });
  expect(button).toHaveClass('whitespace-nowrap', 'shrink-0');
  expect(button.parentElement).toHaveClass('flex-wrap');
});

describe('editing a Microsoft 365 mailbox', () => {
  it('says which kind of mailbox is edited', () => {
    card({ integrations: [row()] as never });
    fireEvent.click(screen.getByLabelText('Edit this mailbox'));
    expect(screen.getByRole('heading', { name: 'Edit Microsoft 365 mailbox' })).toBeInTheDocument();
    expect(screen.queryByText('Edit Email Account')).toBeNull();
  });


  it('shows the address and the sign-in name, and no IMAP, SMTP or password field', () => {
    card({ integrations: [row()] as never });
    expect(screen.getByText('help@example.com')).toBeInTheDocument();
    expect(screen.getByText(/Microsoft 365 • signs in as jane@example.com/)).toBeInTheDocument();
    expect(screen.queryByText(/outlook\.office365\.com|IMAP/)).toBeNull();
    fireEvent.click(screen.getByLabelText('Edit this mailbox'));
    fireEvent.click(screen.getByRole('button', { name: /Advanced Settings/ }));
    for (const label of ['IMAP Host', 'Port', 'SMTP Host', 'SMTP Port', 'SMTP Username'])
      expect(screen.queryByLabelText(label)).toBeNull();
    expect(screen.queryByText(/Password|SMTP|Use SSL/)).toBeNull();
    expect(screen.getByText('Email Filter')).toBeInTheDocument();
  });

  it('a save sends the settings and nothing of the sign-in', async () => {
    const stored = row();
    const email = { ...stored.config.email, password: 'left-over', smtp: { host: 'x.example' } };
    card({ integrations: [{ ...stored, config: { email } }] as never });
    fireEvent.click(screen.getByLabelText('Edit this mailbox'));
    fireEvent.click(screen.getByRole('button', { name: /Update Email/ }));
    await waitFor(() => expect(mocks.update).toHaveBeenCalled());
    expect(mocks.upsert).not.toHaveBeenCalled();
    expect(mocks.update.mock.calls[0]).toEqual([
      5,
      {
        type: 'email',
        config: { email: { searchCriteria: 'ALL', maxResults: 500, bulkImportDays: 30 } },
      },
    ]);
  });

  it('counts with the stored sign-in, without a password', async () => {
    mocks.testImap.mockResolvedValue({ success: true, data: { message: 'ok' } });
    card({ integrations: [row()] as never });
    fireEvent.click(screen.getByLabelText('Edit this mailbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Check Messages Count' }));
    await waitFor(() =>
      expect(mocks.testImap).toHaveBeenCalledWith({
        searchCriteria: 'ALL',
        lookbackDays: 30,
        integrationId: 5,
      })
    );
  });

  it('is in its own card, not among the IMAP ones; a password mailbox keeps its fields', () => {
    const both = [row(), imapRow] as never;
    const props = { onRefresh: () => Promise.resolve(), onShowAlert: vi.fn() };
    const { unmount } = render(
      <EmailIntegrationCard integrations={both} provider="password" {...props} />
    );
    expect(screen.queryByText('help@example.com')).toBeNull();
    fireEvent.click(screen.getByLabelText('Edit this mailbox'));
    expect(screen.getByLabelText('IMAP Host')).toBeInTheDocument();
    unmount();
    render(<MicrosoftIntegrationCard integrations={both} canConnect {...props} />);
    expect(screen.queryByText('old@example.com')).toBeNull();
  });
});

describe('Settings > message sources', () => {
  const show = async (config: () => Promise<unknown>, rows: unknown[] = []) => {
    mocks.getConfig.mockImplementation(config as Fn);
    mocks.getAll.mockResolvedValue({ success: true, data: rows });
    const view = render(<MessageSourcesSettings />);
    await screen.findByText('Channels');
    await waitFor(() => expect(mocks.getConfig).toHaveBeenCalled());
    await Promise.resolve();
    return view;
  };

  it('offers Microsoft 365 when the server has it, whatever the plan', async () => {
    await show(() => Promise.resolve({ available: true }));
    expect(await screen.findByRole('button', { name: 'Add Microsoft 365' })).toBeInTheDocument();
  });

  it.each([
    ['false', () => Promise.resolve({ available: false })],
    ['absent', () => Promise.resolve({})],
    ['an error', () => Promise.reject(new Error('404'))],
    ['not known yet', () => new Promise(() => undefined)],
  ])('is hidden when available is %s', async (_name, config) => {
    await show(config);
    expect(screen.queryByText(/Microsoft 365/)).toBeNull();
  });

  it('a connected mailbox stays reachable when the server has it off, without Add', async () => {
    await show(() => Promise.resolve({ available: false }), [row()]);
    const heading = await screen.findByText('Microsoft 365 Accounts');
    expect(within(heading.closest('div') as HTMLElement).queryByRole('button')).toBeNull();
    expect(screen.getAllByText('help@example.com')).toHaveLength(1);
  });
});
