/** What really leaves for the server: the real service and interceptor, only the transport replaced. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { AxiosAdapter } from 'axios';
import { ThemeProvider } from '@/contexts/ThemeContext';
import { apiClient } from '@/lib/api-client';
import { microsoftHandoff } from '@/lib/oauthHandoff';
import { useAuthStore } from '@/stores/authStore';
import { useDepartmentContextStore } from '@/stores/departmentContextStore';
import { useMicrosoftConnectStore } from '@/features/settings/stores/microsoftConnectStore';
import type { User } from '@/types';
import { MicrosoftIntegrationCard } from '../MicrosoftIntegrationCard';

vi.mock('@/lib/logger', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

type Sent = { method: string; url: string; team: unknown; body: unknown };
const sent: Sent[] = [];
const mailbox = (over: Record<string, unknown> = {}) => ({
  id: 5,
  name: 'help@example.com',
  type: 'email',
  enabled: true,
  departmentId: 3,
  isKnowledgeBase: true,
  hasCredentials: true,
  lastCheckAt: '2026-11-01T00:00:00Z',
  mailboxAddress: 'help@example.com',
  config: {
    email: {
      host: 'outlook.office365.com', port: 993, secure: true, user: 'help@example.com',
      searchCriteria: 'ALL', maxResults: 500, bulkImportDays: 180, lookbackDays: 30,
      aliases: ['a@example.com'],
      oauth: { provider: 'microsoft', address: 'help@example.com', refreshToken: '••••••••' },
    },
  },
  ...over,
});
let everyRow: unknown[] = [];
let teamRows: unknown[] = [];
let callbackId = 5;
let importRestarted = false;
let callbackMore: Record<string, unknown> = {};
let patchMore: Record<string, unknown> = {};
/** Held, the server's answer to the callback waits. */
let hold: Promise<void> | null = null;

const transport: AxiosAdapter = (config) => {
  const headers = config.headers as unknown as Record<string, unknown>;
  const url = config.url ?? '';
  const team = headers['X-Department-Context'];
  sent.push({
    method: String(config.method).toUpperCase(),
    url,
    team,
    body: typeof config.data === 'string' ? JSON.parse(config.data) : config.data,
  });
  const answer = (data: unknown, more = {}) =>
    Promise.resolve({
      data: { success: true, data, ...more }, status: 200, statusText: 'OK', headers: {}, config,
    });
  if (url.endsWith('/microsoft/authorize'))
    return answer({ authUrl: 'https://login.microsoftonline.com/x?state=m1' });
  if (url.endsWith('/microsoft/callback')) {
    // The server has saved it: from now on it is in the list of the whole workspace.
    if (callbackId === 9) everyRow = [mailbox({ id: 9, enabled: false, lastCheckAt: null })];
    const saved = { id: callbackId, name: 'help@example.com', email: 'help@example.com' };
    return (hold ?? Promise.resolve()).then(() => answer(saved, callbackMore));
  }
  if (url === '/api/integrations' && config.method === 'get')
    return answer(team === undefined ? everyRow : teamRows);
  if (config.method === 'patch') return answer({ id: 5 }, { ...(importRestarted ? { importRestarted } : {}), ...patchMore });
  if (url.endsWith('/count-jobs')) return new Promise(() => undefined);
  if (url === '/api/departments')
    return answer([{ id: 1, name: 'Support', active: true, isDefault: true }]);
  return answer([]);
};
const realAdapter = apiClient.defaults.adapter;
const calls = (method: string, url: RegExp) =>
  sent.filter((each) => each.method === method && url.test(each.url));
const selectTeams = (ids: number[]) => useDepartmentContextStore.getState().setSelected(ids);

beforeEach(() => {
  sent.length = 0;
  sessionStorage.clear();
  everyRow = [mailbox()];
  teamRows = [];
  callbackId = 5;
  importRestarted = false;
  callbackMore = {};
  patchMore = {};
  hold = null;
  apiClient.defaults.adapter = transport;
  useMicrosoftConnectStore.getState().reset();
  useAuthStore.setState({
    selectedOrganizationId: 5,
    user: { id: 1, email: 'a@example.com', firstName: 'A', role: 'user' } as User,
  });
  vi.spyOn(window, 'open').mockImplementation(
    () =>
      ({
        close: vi.fn(), location: { href: '' },
        sessionStorage: { setItem: vi.fn(), removeItem: vi.fn() },
      }) as unknown as Window
  );
});
afterEach(() => {
  apiClient.defaults.adapter = realAdapter;
  selectTeams([]);
  vi.restoreAllMocks();
});

const card = (integrations: unknown[]) => {
  const onShowAlert = vi.fn();
  const view = render(
    <ThemeProvider>
      <MicrosoftIntegrationCard
        integrations={integrations as never}
        canConnect
        onRefresh={() => Promise.resolve()}
        onShowAlert={onShowAlert}
      />
    </ThemeProvider>
  );
  return { ...view, onShowAlert };
};
const teamStates: Array<[string, number[]]> = [
  ['all teams', []],
  ['the mailbox’s own team', [3]],
  ['another team', [7]],
  ['several teams', [3, 7]],
];

describe('saving a connected Microsoft mailbox', () => {
  it.each(teamStates)('with %s selected: PATCH by id, never POST by name', async (_name, teams) => {
    selectTeams(teams);
    const { onShowAlert } = card([mailbox()]);
    fireEvent.click(screen.getByLabelText('Edit this mailbox'));
    fireEvent.click(screen.getByRole('button', { name: /Update Email/ }));
    await waitFor(() => expect(onShowAlert).toHaveBeenCalled());
    expect(calls('PATCH', /./)).toEqual([
      {
        method: 'PATCH',
        url: '/api/integrations/5',
        team: teams.length ? teams.join(',') : undefined,
        body: {
          type: 'email',
          config: { email: { searchCriteria: 'ALL', maxResults: 500, bulkImportDays: 180 } },
        },
      },
    ]);
    expect(calls('POST', /\/api\/integrations$/)).toEqual([]);
    const alert = onShowAlert.mock.calls[0][0] as { description: string };
    expect(alert.description).toMatch(/settings were saved/);
    expect(alert.description).not.toMatch(/redential/);
  });

  it('a longer range says that older mail is coming', async () => {
    importRestarted = true;
    const { onShowAlert } = card([mailbox()]);
    fireEvent.click(screen.getByLabelText('Edit this mailbox'));
    fireEvent.click(screen.getByRole('button', { name: /Advanced Settings/ }));
    fireEvent.click(screen.getByRole('button', { name: /last 6 months/i }));
    expect(screen.queryByText(/All Time/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Last Year' }));
    fireEvent.click(screen.getByRole('button', { name: /Update Email/ }));
    await waitFor(() => expect(onShowAlert).toHaveBeenCalled());
    expect(calls('PATCH', /./)[0].body).toMatchObject({
      config: { email: { bulkImportDays: 365, bulkImportSince: null } },
    });
    expect(JSON.stringify(onShowAlert.mock.calls)).toMatch(/being imported now/);
  });

  it('counts with the stored range', async () => {
    card([mailbox()]);
    fireEvent.click(screen.getByLabelText('Edit this mailbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Check Messages Count' }));
    await waitFor(() => expect(calls('POST', /test-imap/)).toHaveLength(1));
    expect(calls('POST', /test-imap/)[0].body).toEqual({
      searchCriteria: 'ALL', lookbackDays: 180, integrationId: 5,
    });
  });
});

describe('the Knowledge Base switch of a connected Microsoft mailbox', () => {
  const kb = () => screen.getByLabelText('Mine past threads for the Knowledge Base');
  const edit = (isKnowledgeBase: boolean) => {
    const view = card([mailbox({ isKnowledgeBase })]);
    fireEvent.click(screen.getByLabelText('Edit this mailbox'));
    return view;
  };
  const save = async (onShowAlert: ReturnType<typeof vi.fn>) => {
    fireEvent.click(screen.getByRole('button', { name: /Update Email/ }));
    await waitFor(() => expect(onShowAlert).toHaveBeenCalled());
    return {
      body: calls('PATCH', /./)[0].body as Record<string, unknown>,
      alert: onShowAlert.mock.calls[0][0] as { description: string; variant: string },
    };
  };
  const switchOn = () => {
    fireEvent.click(kb());
    fireEvent.click(screen.getByRole('button', { name: 'Mine past threads' }));
  };

  it.each([true, false])('untouched (%s), the save says nothing about it', async (on) => {
    const { onShowAlert } = edit(on);
    const { body } = await save(onShowAlert);
    expect(body).not.toHaveProperty('isKnowledgeBase');
    expect(JSON.stringify(body)).not.toMatch(/isKnowledgeBase/);
  });

  it('on: asked first, then sent', async () => {
    const { onShowAlert } = edit(false);
    switchOn();
    const { body, alert } = await save(onShowAlert);
    expect(body.isKnowledgeBase).toBe(true);
    expect(JSON.stringify(body.config)).not.toMatch(/isKnowledgeBase/);
    expect(alert.variant).toBe('success');
    expect(alert.description).not.toMatch(/nothing is mined/);
  });

  it('on without a plan: says that nothing is mined yet', async () => {
    patchMore = { kbMiningDeferred: 'plan_inactive' };
    const { onShowAlert } = edit(false);
    switchOn();
    const { alert } = await save(onShowAlert);
    expect(alert.variant).toBe('warning');
    expect(alert.description).toMatch(/settings were saved.*nothing is mined yet/s);
  });

  // The list is read again while the form is open (someone else switched it meanwhile).
  const reread = (view: ReturnType<typeof card>, isKnowledgeBase: boolean) =>
    view.rerender(
      <ThemeProvider>
        <MicrosoftIntegrationCard
          integrations={[mailbox({ isKnowledgeBase })] as never}
          canConnect
          onRefresh={() => Promise.resolve()}
          onShowAlert={view.onShowAlert}
        />
      </ThemeProvider>
    );

  it.each([true, false])('untouched while the list changed (%s when opened): no change sent', async (on) => {
    const view = edit(on);
    reread(view, !on);
    const { body } = await save(view.onShowAlert);
    expect(body).not.toHaveProperty('isKnowledgeBase');
  });

  it('switched on and off again: no change sent', async () => {
    const view = edit(false);
    reread(view, true);
    switchOn();
    fireEvent.click(kb());
    const { body } = await save(view.onShowAlert);
    expect(body).not.toHaveProperty('isKnowledgeBase');
  });

  it('the save button reads as on every mailbox form', () => {
    edit(false);
    expect(screen.getByRole('button', { name: 'Update Email' })).toBeInTheDocument();
  });

  it('off', async () => {
    const { onShowAlert } = edit(true);
    fireEvent.click(kb());
    expect((await save(onShowAlert)).body.isKnowledgeBase).toBe(false);
  });
});

const signIn = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Add Microsoft 365' }));
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Connect with Microsoft' })).not.toBeInactive()
  );
  fireEvent.click(screen.getByRole('button', { name: 'Connect with Microsoft' }));
  await waitFor(() => expect(calls('POST', /authorize/)).toHaveLength(1));
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  act(() => {
    window.dispatchEvent(
      new MessageEvent('message', {
        data: microsoftHandoff.successMessage('c1', 'm1'),
        origin: window.location.origin,
      })
    );
  });
  await waitFor(() => expect(calls('POST', /callback/)).toHaveLength(1));
};

describe('connecting with a team selected in the header', () => {
  it.each(teamStates)('%s: a mailbox of another team keeps its teams', async (_name, teams) => {
    selectTeams(teams);
    const { onShowAlert } = card([]);
    await signIn();
    await waitFor(() => expect(onShowAlert).toHaveBeenCalled());
    expect(calls('PUT', /departments/)).toEqual([]);
    expect(onShowAlert).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Signed in again' })
    );
  });

  it.each(teamStates)('%s: a new mailbox gets its teams and opens', async (_name, teams) => {
    selectTeams(teams);
    callbackId = 9;
    everyRow = [];
    const { onShowAlert } = card([]);
    await signIn();
    await waitFor(() => expect(onShowAlert).toHaveBeenCalled());
    expect(calls('PUT', /\/9\/departments$/)).toHaveLength(1);
    expect(await screen.findByText('Review before the first sync')).toBeInTheDocument();
  });

  it('when the known mailboxes cannot be read, no teams are written', async () => {
    const { onShowAlert } = card([]);
    const broken: AxiosAdapter = (config) =>
      config.url === '/api/integrations' && config.method === 'get'
        ? Promise.reject(new Error('down'))
        : transport(config);
    apiClient.defaults.adapter = broken;
    await signIn();
    await waitFor(() => expect(onShowAlert).toHaveBeenCalled());
    expect(calls('PUT', /departments/)).toEqual([]);
  });
});

it('a result that comes while the card is closed is shown when it opens again', async () => {
  callbackId = 9;
  everyRow = [];
  let release: () => void = () => undefined;
  hold = new Promise((resolve) => {
    release = resolve;
  });
  const first = card([]);
  await signIn();
  first.unmount();
  release();
  await waitFor(() => expect(calls('PUT', /\/9\/departments$/)).toHaveLength(1));
  const second = card([]);
  await waitFor(() =>
    expect(second.onShowAlert).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Mailbox connected' })
    )
  );
  expect(second.onShowAlert).toHaveBeenCalledTimes(1);
  expect(first.onShowAlert).not.toHaveBeenCalled();
  second.unmount();
  const third = card([]);
  await act(() => new Promise((resolve) => setTimeout(resolve, 60)));
  expect(third.onShowAlert).not.toHaveBeenCalled();
});

it('a result of another workspace is not shown here', async () => {
  callbackId = 9;
  everyRow = [];
  let release: () => void = () => undefined;
  hold = new Promise((resolve) => {
    release = resolve;
  });
  const first = card([]);
  await signIn();
  first.unmount();
  useAuthStore.setState({ selectedOrganizationId: 6 });
  release();
  const second = card([]);
  await act(() => new Promise((resolve) => setTimeout(resolve, 60)));
  expect(second.onShowAlert).not.toHaveBeenCalled();
  expect(calls('PUT', /departments/)).toEqual([]);
});

describe('the server says whether the mailbox was there already', () => {
  it('an old mailbox, not in the list read before: its teams are kept', async () => {
    callbackMore = { reconnected: true };
    callbackId = 9;
    everyRow = [];
    const { onShowAlert } = card([]);
    await signIn();
    await waitFor(() => expect(onShowAlert).toHaveBeenCalled());
    expect(onShowAlert).toHaveBeenCalledWith(expect.objectContaining({ title: 'Signed in again' }));
    expect(calls('PUT', /departments/)).toEqual([]);
  });

  it('a new one, though the list was unreadable or already had it: it gets its teams', async () => {
    callbackMore = { reconnected: false };
    const { onShowAlert } = card([]);
    await signIn();
    await waitFor(() => expect(onShowAlert).toHaveBeenCalled());
    expect(onShowAlert).toHaveBeenCalledWith(expect.objectContaining({ title: 'Mailbox connected' }));
    expect(calls('PUT', /\/5\/departments$/)).toHaveLength(1);
  });

  it('an unreadable list leaves nothing unclear then', async () => {
    callbackMore = { reconnected: true };
    apiClient.defaults.adapter = (config) =>
      config.url === '/api/integrations' && config.method === 'get'
        ? Promise.reject(new Error('down'))
        : transport(config);
    const { onShowAlert } = card([]);
    await signIn();
    await waitFor(() => expect(onShowAlert).toHaveBeenCalled());
    expect(onShowAlert).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Signed in again', variant: 'success' })
    );
  });
});

describe('no workspace was selected when the sign-in began', () => {
  const user = { id: 1, email: 'a@example.com', firstName: 'A', role: 'user' } as User;
  const begin = async (home: number | undefined) => {
    useAuthStore.setState({
      selectedOrganizationId: null,
      user: { ...user, organizationId: home } as User,
    });
    callbackId = 9;
    everyRow = [];
    let release: () => void = () => undefined;
    hold = new Promise((resolve) => {
      release = resolve;
    });
    const view = card([]);
    await signIn();
    return { ...view, release };
  };
  const choose = (id: number) =>
    act(() => {
      useAuthStore.getState().setSelectedOrganization(id);
    });

  it.each([
    ['unknown', undefined],
    ['the same', 6],
  ])('the app chooses one by itself (own workspace %s): the result is shown', async (_n, home) => {
    const { onShowAlert, release } = await begin(home);
    choose(6);
    expect(screen.getByText(/can take up to a minute/)).toBeInTheDocument();
    release();
    await waitFor(() =>
      expect(onShowAlert).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Mailbox connected', variant: 'success' })
      )
    );
    expect(calls('PUT', /\/9\/departments$/)).toHaveLength(1);
  });

  it('it chooses another than the person’s own: the result is shown, no teams are written there', async () => {
    const { onShowAlert, release } = await begin(2);
    choose(6);
    release();
    await waitFor(() =>
      expect(onShowAlert).toHaveBeenCalledWith(
        expect.objectContaining({ description: expect.stringMatching(/teams could not be saved/) as string })
      )
    );
    expect(calls('PUT', /departments/)).toEqual([]);
  });

  it.each([undefined, 6])('a switch after that choice drops it (own workspace %s)', async (home) => {
    const { onShowAlert, release } = await begin(home);
    choose(6);
    choose(7);
    release();
    await act(() => new Promise((resolve) => setTimeout(resolve, 60)));
    expect(onShowAlert).not.toHaveBeenCalled();
  });

  it('so does another person signing in', async () => {
    const { onShowAlert, release } = await begin(undefined);
    act(() => {
      useAuthStore.setState({ user: { ...user, id: 2 } as User, selectedOrganizationId: 6 });
    });
    release();
    await act(() => new Promise((resolve) => setTimeout(resolve, 60)));
    expect(onShowAlert).not.toHaveBeenCalled();
  });

  it('and opening a workspace in the console, which is a choice of the person', async () => {
    const { onShowAlert, release } = await begin(undefined);
    window.history.replaceState(null, '', '/console/workspace/6');
    choose(6);
    window.history.replaceState(null, '', '/');
    release();
    await act(() => new Promise((resolve) => setTimeout(resolve, 60)));
    expect(onShowAlert).not.toHaveBeenCalled();
  });
});
