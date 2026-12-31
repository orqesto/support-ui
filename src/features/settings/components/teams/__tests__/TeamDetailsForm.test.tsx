import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError } from '@/test/apiError';
import type * as BuilderService from '../../../services/teamBuilder.service';
import { AI_ON, newClient, openAdvanced, type } from './newTeamKit';

const svc = vi.hoisted(() => ({
  ruleSummary: vi.fn(),
  teamRules: vi.fn(),
  listTeamMailboxes: vi.fn(),
  setMailboxes: vi.fn(),
  tryEmail: vi.fn(),
}));
vi.mock('../../../services/teamBuilder.service', async (orig) => ({
  ...(await orig<typeof BuilderService>()),
  teamBuilderService: svc,
}));
const update = vi.hoisted(() => vi.fn());
vi.mock('@/services/department.service', () => ({ departmentService: { update } }));
const teamsState = vi.hoisted(() => ({ data: [] as unknown[], refetch: vi.fn() }));
vi.mock('@/hooks/useDepartments', () => ({
  useDepartments: () => ({ data: teamsState.data, isLoading: false, refetch: teamsState.refetch }),
}));

const { TeamPage } = await import('../TeamPage');

const TEAM = {
  id: 5,
  name: 'Repairs',
  description: 'Repairs and warranty claims',
  exampleMessages: ['My lamp broke'],
  color: '#112233',
  active: true,
  isDefault: false,
};
const box = (id: number, label: string, linked: boolean, extra = {}) => ({
  id,
  label,
  linked,
  enabled: true,
  activeTeams: 2,
  autoReplyEnabled: linked ? true : null,
  ...extra,
});
const SALES = box(11, 'sales@shop.example', true);
const HELP = box(12, 'help@shop.example', false);
const OLD = box(13, 'old@shop.example', true, { enabled: false });
const list = (mailboxes: unknown[], aiChoice: unknown = AI_ON) => ({ mailboxes, aiChoice });

const page = (teamId: number) => (
  <MemoryRouter initialEntries={['/settings/teams/5']}>
    <QueryClientProvider client={client}>
      <Routes>
        <Route
          path="/settings/teams/5"
          element={
            <>
              <TeamPage teamId={teamId} />
              <Link to="/elsewhere">Outside the page</Link>
            </>
          }
        />
        <Route path="*" element={<p>another page</p>} />
      </Routes>
    </QueryClientProvider>
  </MemoryRouter>
);
let client = newClient();
const renderPage = async () => {
  const view = render(page(5));
  await screen.findByLabelText('sales@shop.example');
  return view;
};
const save = () => screen.getByRole('button', { name: 'Save changes' });
const tick = (label: string) => fireEvent.click(screen.getByLabelText(label));
const value = (label: string) =>
  screen.getByLabelText<HTMLInputElement | HTMLTextAreaElement>(label).value;
const ticked = (label: string) => screen.getByLabelText<HTMLInputElement>(label).checked;
const refused = (code: string, status = 409) => apiError(status, { code, error: 'server words' });

/** Saves, and checks the order the two calls go out in. */
const saveInOrder = async (expected: string[]) => {
  const order: string[] = [];
  update.mockImplementationOnce(() => Promise.resolve(order.push('patch')));
  svc.setMailboxes.mockImplementationOnce(() => Promise.resolve(order.push('put')));
  fireEvent.click(save());
  await waitFor(() => expect(order).toEqual(expected));
};

beforeEach(() => {
  client = newClient();
  teamsState.data = [TEAM, { ...TEAM, id: 6, name: 'Billing', description: null }];
  svc.ruleSummary.mockResolvedValue([{ flow: 'routing', total: 2, active: 2, neverFired: 0 }]);
  svc.teamRules.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 50 });
  svc.listTeamMailboxes.mockResolvedValue(list([SALES, HELP, OLD]));
  svc.setMailboxes.mockResolvedValue(undefined);
  update.mockResolvedValue(TEAM);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('TeamPage: the plain-words fields', () => {
  it('shows what is saved, switched-off mailboxes too, with nothing to save', async () => {
    await renderPage();
    expect(value('Team name')).toBe('Repairs');
    expect(value('What does it handle?')).toBe('Repairs and warranty claims');
    expect(value('Example email 1')).toBe('My lamp broke');
    expect([ticked('sales@shop.example'), ticked('help@shop.example')]).toEqual([true, false]);
    expect(screen.getByLabelText<HTMLInputElement>(/old@shop.example/).checked).toBe(true);
    expect(save()).toBeInactive();
    expect(svc.listTeamMailboxes).toHaveBeenCalledWith(5);
  });

  it('a team without the new fields (older answer) shows them empty', async () => {
    teamsState.data = [{ ...TEAM, description: null, exampleMessages: undefined }];
    await renderPage();
    expect(value('What does it handle?')).toBe('');
    expect(screen.queryByLabelText('Example email 1')).toBeNull();
    expect(save()).toBeInactive();
  });

  it('one Save: PATCH with the changed fields, cleaned, then PUT with the mailboxes', async () => {
    await renderPage();
    type('Team name', '  Fixes ');
    type('What does it handle?', ' Broken things ');
    fireEvent.click(screen.getByRole('button', { name: 'Add an example' }));
    type('Example email 2', '  ');
    type('Example email 1', ' It is cracked ');
    tick('help@shop.example');
    const order: string[] = [];
    update.mockImplementationOnce(() => Promise.resolve(order.push('patch')));
    svc.setMailboxes.mockImplementationOnce(() => {
      svc.listTeamMailboxes.mockResolvedValue(list([SALES, { ...HELP, linked: true }, OLD]));
      return Promise.resolve(order.push('put'));
    });
    fireEvent.click(save());
    expect(await screen.findByText('Saved.')).toBeTruthy();
    expect(update).toHaveBeenCalledWith(5, {
      name: 'Fixes',
      description: 'Broken things',
      exampleMessages: ['It is cracked'],
    });
    expect(svc.setMailboxes).toHaveBeenCalledWith(5, [11, 12, 13]);
    expect(order).toEqual(['patch', 'put']);
    expect(value('Team name')).toBe('Fixes');
    expect(ticked('help@shop.example')).toBe(true);
    expect(save()).toBeInactive();
    expect(teamsState.refetch).toHaveBeenCalled();
  });

  it('sends only what changed', async () => {
    await renderPage();
    type('What does it handle?', 'Broken things of all kinds');
    fireEvent.click(save());
    await screen.findByText('Saved.');
    expect(update).toHaveBeenCalledWith(5, { description: 'Broken things of all kinds' });
    expect(svc.setMailboxes).not.toHaveBeenCalled();
    tick('help@shop.example');
    expect(screen.queryByText('Saved.')).toBeNull();
    fireEvent.click(save());
    await waitFor(() => expect(svc.setMailboxes).toHaveBeenCalledWith(5, [11, 12, 13]));
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('a double click saves once', async () => {
    await renderPage();
    type('Team name', 'Fixes');
    const button = save();
    act(() => {
      button.click();
      button.click();
    });
    await screen.findByText('Saved.');
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('an empty name cannot be saved and says why', async () => {
    await renderPage();
    type('Team name', '  ');
    expect(save()).toBeInactive();
    expect(screen.getByText('Enter a team name.')).toBeTruthy();
  });

  it('what is typed while a save is out stays and is still unsaved', async () => {
    await renderPage();
    let finish = (): void => undefined;
    update.mockReturnValueOnce(new Promise<void>((resolve) => (finish = resolve)));
    type('Team name', 'Fixes');
    fireEvent.click(save());
    type('What does it handle?', 'Typed later');
    act(() => finish());
    await waitFor(() => expect(teamsState.refetch).toHaveBeenCalled());
    expect(value('What does it handle?')).toBe('Typed later');
    expect(value('Team name')).toBe('Fixes');
    expect(save()).not.toBeInactive();
    expect(screen.queryByText('Saved.')).toBeNull();
  });

  it('a mailbox ticked while a save is out stays ticked and unsaved', async () => {
    await renderPage();
    let finish = (): void => undefined;
    svc.setMailboxes.mockReturnValueOnce(new Promise<void>((resolve) => (finish = resolve)));
    tick('help@shop.example');
    fireEvent.click(save());
    tick('sales@shop.example');
    act(() => finish());
    await waitFor(() => expect(teamsState.refetch).toHaveBeenCalled());
    expect(ticked('sales@shop.example')).toBe(false);
    expect(save()).not.toBeInactive();
  });

  it('saved ticks stay while the list loads again, with nothing left to save', async () => {
    await renderPage();
    tick('help@shop.example');
    // The list asked for before the PUT answers; the one after it does not.
    svc.listTeamMailboxes
      .mockResolvedValueOnce(list([SALES, HELP, OLD]))
      .mockReturnValue(new Promise(() => undefined));
    fireEvent.click(save());
    expect(await screen.findByText('Saved.')).toBeTruthy();
    expect(ticked('help@shop.example')).toBe(true);
    expect(save()).toBeInactive();
  });

  it('a list kept from an earlier visit is not shown: the ticks wait for the fresh one', async () => {
    client.setQueryData(['team-mailboxes', 5], list([SALES]));
    svc.listTeamMailboxes.mockReturnValue(new Promise(() => undefined));
    render(page(5));
    expect(await screen.findByLabelText('Team name')).toBeTruthy();
    expect(screen.queryByLabelText('sales@shop.example')).toBeNull();
  });

  it('a partial save says what was saved and what was not, and keeps the ticks', async () => {
    svc.setMailboxes.mockRejectedValueOnce(await refused('MAILBOX_NEEDS_TEAM'));
    await renderPage();
    type('Team name', 'Fixes');
    tick('sales@shop.example');
    fireEvent.click(save());
    const alert = await screen.findByText(/^Saved: team name\. Not saved: mailboxes\./);
    expect(alert.textContent).toContain('only active team');
    expect(ticked('sales@shop.example')).toBe(false);
    expect(value('Team name')).toBe('Fixes');
    // The next try sends only the rest.
    fireEvent.click(save());
    await screen.findByText('Saved.');
    expect(update).toHaveBeenCalledTimes(1);
    expect(svc.setMailboxes).toHaveBeenCalledTimes(2);
  });

  it('a partial save with a server failure does not claim the mailboxes were not saved', async () => {
    svc.setMailboxes.mockRejectedValueOnce(await apiError(500, {}));
    await renderPage();
    type('Team name', 'Fixes');
    tick('help@shop.example');
    fireEvent.click(save());
    expect(
      await screen.findByText(/^Saved: team name\. The answer for mailboxes did not arrive/)
    ).toBeTruthy();
  });

  it('a refused first call sends no second one and says nothing was saved', async () => {
    update.mockRejectedValueOnce(await refused('TEAM_NEEDS_RULE_OR_DESCRIPTION', 400));
    await renderPage();
    type('What does it handle?', '');
    tick('help@shop.example');
    fireEvent.click(save());
    expect((await screen.findByText(/^Nothing was saved\./)).textContent).toContain(
      'at least 10 characters'
    );
    expect(svc.setMailboxes).not.toHaveBeenCalled();
    expect(value('What does it handle?')).toBe('');
    expect(ticked('help@shop.example')).toBe(true);
  });

  it('a first call with no clear answer: says so, and that the mailboxes were not sent', async () => {
    update.mockRejectedValueOnce(await apiError(500, {}));
    await renderPage();
    type('Team name', 'Fixes');
    tick('help@shop.example');
    fireEvent.click(save());
    expect(
      await screen.findByText(/^The answer for team name did not arrive.* Not saved: mailboxes\./)
    ).toBeTruthy();
  });

  it.each([
    ['MAILBOX_NEEDS_TEAM', /only active team or the default team of a mailbox you unticked/],
    ['DEFAULT_TEAM_NEEDS_MAILBOX', /The default team needs at least one mailbox/],
    ['TEAM_NEEDS_RULE_OR_DESCRIPTION', /at least 10 characters/],
    ['PLAN_TEAM_LIMIT', /more teams switched on than its plan allows/],
    ['TEAMS_SWITCHED_OFF', /Teams are switched off in this workspace/],
    ['TEAM_INACTIVE', /This team is switched off/],
    ['TEAM_NAME_TAKEN', /A team with this name already exists/],
    ['SOMETHING_NEW', /server words/],
  ])('refusal %s in plain words', async (code, words) => {
    svc.setMailboxes.mockRejectedValueOnce(await refused(code));
    await renderPage();
    tick('help@shop.example');
    fireEvent.click(save());
    expect((await screen.findByText(/^Nothing was saved\./)).textContent).toMatch(words);
  });

  it('the switch-off warning names each removed mailbox; automatic replies only if they were off', async () => {
    svc.listTeamMailboxes.mockResolvedValue(
      list([SALES, box(14, 'quiet@shop.example', true, { autoReplyEnabled: false }), HELP])
    );
    await renderPage();
    const again = /automatic replies may be on/;
    expect(screen.queryByText(/will no longer reach/)).toBeNull();
    tick('sales@shop.example');
    expect(
      screen.getByText('New mail to sales@shop.example will no longer reach this team.')
    ).toBeTruthy();
    expect(screen.queryByText(again)).toBeNull();
    tick('quiet@shop.example');
    expect(
      screen.getByText(/New mail to quiet@shop.example will no longer reach this team\./)
        .textContent
    ).toMatch(again);
    tick('sales@shop.example');
    expect(screen.queryByText(/New mail to sales/)).toBeNull();
    expect(save()).not.toBeInactive();
  });

  it('ticks follow a mailbox linked elsewhere meanwhile; a save does not drop it', async () => {
    await renderPage();
    tick('sales@shop.example');
    svc.listTeamMailboxes.mockResolvedValue(list([SALES, { ...HELP, linked: true }, OLD]));
    await act(async () => void (await client.invalidateQueries({ queryKey: ['team-mailboxes'] })));
    await waitFor(() => expect(ticked('help@shop.example')).toBe(true));
    fireEvent.click(save());
    await waitFor(() => expect(svc.setMailboxes).toHaveBeenCalledWith(5, [12, 13]));
  });

  it('a save uses the list as it is now: keeps a new link, drops a deleted mailbox', async () => {
    await renderPage();
    tick('help@shop.example');
    const fresh = box(15, 'new@shop.example', true);
    svc.listTeamMailboxes.mockResolvedValue(list([SALES, HELP, fresh]));
    fireEvent.click(save());
    await waitFor(() => expect(svc.setMailboxes).toHaveBeenCalledWith(5, [11, 12, 15]));
  });

  it('a list request already out when Save is pressed is not trusted: it asks again', async () => {
    await renderPage();
    tick('help@shop.example');
    let late: (value: unknown) => void = () => undefined;
    svc.listTeamMailboxes.mockReturnValueOnce(new Promise((resolve) => (late = resolve)));
    void client.invalidateQueries({ queryKey: ['team-mailboxes'] });
    await waitFor(() => expect(svc.listTeamMailboxes).toHaveBeenCalledTimes(2));
    svc.listTeamMailboxes.mockResolvedValue(list([SALES, HELP]));
    fireEvent.click(save());
    await waitFor(() => expect(svc.setMailboxes).toHaveBeenCalledWith(5, [11, 12]));
    late(list([]));
  });

  it('the fresh list cannot be loaded: no PUT, and the page says the mailboxes were not saved', async () => {
    await renderPage();
    type('Team name', 'Fixes');
    tick('help@shop.example');
    svc.listTeamMailboxes.mockRejectedValueOnce(new Error('down'));
    fireEvent.click(save());
    expect(
      await screen.findByText(/^Saved: team name\. Not saved: mailboxes\. Their list could not/)
    ).toBeTruthy();
    expect(svc.setMailboxes).not.toHaveBeenCalled();
    expect(ticked('help@shop.example')).toBe(true);
  });

  it.each([409, 500])('a failed PUT (%i) loads the list again', async (status) => {
    svc.setMailboxes.mockRejectedValueOnce(await apiError(status, {}));
    await renderPage();
    tick('help@shop.example');
    fireEvent.click(save());
    // Opening, before the PUT, after it.
    await waitFor(() => expect(svc.listTeamMailboxes).toHaveBeenCalledTimes(3));
  });

  it('a saved PUT reloads this list and marks the New team list stale', async () => {
    client.setQueryData(['team-builder-mailboxes'], list([]));
    await renderPage();
    tick('help@shop.example');
    fireEvent.click(save());
    await screen.findByText('Saved.');
    await waitFor(() => expect(svc.listTeamMailboxes).toHaveBeenCalledTimes(3));
    expect(client.getQueryState(['team-builder-mailboxes'])?.isInvalidated).toBe(true);
  });

  it('opening the page loads the list even when a recent one is kept', async () => {
    client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 300_000 } } });
    client.setQueryData(['team-mailboxes', 5], list([]));
    await renderPage();
    expect(svc.listTeamMailboxes).toHaveBeenCalledTimes(1);
  });

  it('a later change by a colleague replaces what this page saved', async () => {
    const view = await renderPage();
    type('Team name', 'Fixes');
    fireEvent.click(save());
    await screen.findByText('Saved.');
    view.rerender(page(5));
    expect(value('Team name')).toBe('Fixes');
    teamsState.data = [{ ...TEAM, description: 'Other words here' }];
    view.rerender(page(5));
    expect(value('Team name')).toBe('Fixes');
    teamsState.data = [{ ...TEAM, name: 'Fixes', description: 'Other words here' }];
    view.rerender(page(5));
    teamsState.data = [{ ...TEAM, name: 'By a colleague', description: 'Other words here' }];
    view.rerender(page(5));
    expect(value('Team name')).toBe('By a colleague');
    expect(save()).toBeInactive();
  });

  it.each(['', 'short'])('description "%s" and no mailbox left: mailboxes first', async (text) => {
    await renderPage();
    type('What does it handle?', text);
    fireEvent.click(screen.getByRole('button', { name: 'Untick all mailboxes' }));
    await saveInOrder(['put', 'patch']);
  });

  it.each([
    ['a mailbox stays', 'short', ['sales@shop.example']],
    ['the description is long enough', 'Long enough text', ['sales@shop.example', 'old']],
  ])('%s: fields first', async (_why, text, unticked) => {
    await renderPage();
    type('What does it handle?', text);
    for (const label of unticked) fireEvent.click(screen.getByLabelText(new RegExp(label)));
    await saveInOrder(['patch', 'put']);
  });

  it('an old short description that is not being changed: fields first', async () => {
    teamsState.data = [{ ...TEAM, description: 'short' }];
    await renderPage();
    type('Team name', 'Fixes');
    fireEvent.click(screen.getByRole('button', { name: 'Untick all mailboxes' }));
    await saveInOrder(['patch', 'put']);
  });

  it.each([
    ['What does it handle?', { description: 'From a colleague' }, 'From a colleague'],
    ['Example email 1', { exampleMessages: ['From a colleague'] }, 'From a colleague'],
  ])("%s: a colleague's later change replaces the saved value", async (label, change, text) => {
    const view = await renderPage();
    type(label, 'Saved from this page');
    fireEvent.click(save());
    await screen.findByText('Saved.');
    teamsState.data = [{ ...TEAM, name: 'Unrelated change' }];
    view.rerender(page(5));
    expect(value(label)).toBe('Saved from this page');
    teamsState.data = [{ ...TEAM, ...change }];
    view.rerender(page(5));
    expect(value(label)).toBe(text);
  });

  it('no clear answer, and the reloaded list shows it saved: still no "Saved."', async () => {
    svc.setMailboxes.mockRejectedValueOnce(await apiError(500, {}));
    await renderPage();
    svc.listTeamMailboxes
      .mockResolvedValueOnce(list([SALES, HELP, OLD]))
      .mockResolvedValue(list([SALES, { ...HELP, linked: true }, OLD]));
    tick('help@shop.example');
    fireEvent.click(save());
    await screen.findByText(/^The answer for mailboxes did not arrive/);
    await waitFor(() => expect(save()).toBeInactive());
    expect(screen.queryByText('Saved.')).toBeNull();
  });

  const emptyAll = () => {
    type('What does it handle?', '');
    fireEvent.click(screen.getByRole('button', { name: 'Untick all mailboxes' }));
    fireEvent.click(save());
  };

  it('mailboxes first, then a refused PATCH: says which part is saved', async () => {
    update.mockRejectedValueOnce(await refused('TEAM_NEEDS_RULE_OR_DESCRIPTION', 400));
    await renderPage();
    emptyAll();
    expect(
      (await screen.findByText(/^Saved: mailboxes\. Not saved: "What does it handle\?"\./))
        .textContent
    ).toContain('chat channel');
  });

  it('mailboxes first and refused: nothing was saved, no PATCH', async () => {
    svc.setMailboxes.mockRejectedValueOnce(await refused('MAILBOX_NEEDS_TEAM'));
    await renderPage();
    emptyAll();
    expect(await screen.findByText(/^Nothing was saved\./)).toBeTruthy();
    expect(update).not.toHaveBeenCalled();
  });

  it('mailboxes first and no clear answer: the text was not sent', async () => {
    svc.setMailboxes.mockRejectedValueOnce(await apiError(500, {}));
    await renderPage();
    emptyAll();
    expect(
      await screen.findByText(/^The answer for mailboxes did not arrive.* Not saved: "What/)
    ).toBeTruthy();
    expect(update).not.toHaveBeenCalled();
  });

  it('mailboxes first and their fresh list fails: nothing was sent', async () => {
    await renderPage();
    svc.listTeamMailboxes.mockRejectedValueOnce(new Error('down'));
    emptyAll();
    expect(
      await screen.findByText(/^Nothing was saved\. The list of mailboxes could not/)
    ).toBeTruthy();
    expect(update).not.toHaveBeenCalled();
    expect(svc.setMailboxes).not.toHaveBeenCalled();
  });

  it('a refused mailbox link has its own words, without chat channels', async () => {
    svc.setMailboxes.mockRejectedValueOnce(await refused('TEAM_NEEDS_RULE_OR_DESCRIPTION', 400));
    await renderPage();
    tick('help@shop.example');
    fireEvent.click(save());
    const text = (await screen.findByText(/^Nothing was saved\./)).textContent;
    expect(text).toContain('To add a mailbox');
    expect(text).not.toContain('chat');
  });

  it('a new save clears the old error, is busy meanwhile, and an error shows no Saved', async () => {
    update.mockRejectedValueOnce(await refused('TEAM_INACTIVE'));
    await renderPage();
    type('Team name', 'Fixes');
    fireEvent.click(save());
    await screen.findByText(/^Nothing was saved\./);
    expect(screen.queryByText('Saved.')).toBeNull();
    let finish = (): void => undefined;
    update.mockReturnValueOnce(new Promise<void>((resolve) => (finish = resolve)));
    fireEvent.click(save());
    expect(screen.queryByText(/^Nothing was saved\./)).toBeNull();
    expect(save()).toBeInactive();
    act(() => finish());
    expect(await screen.findByText('Saved.')).toBeTruthy();
  });

  it('mailboxes that cannot be loaded: said, can be loaded again, the texts still save', async () => {
    svc.listTeamMailboxes.mockRejectedValueOnce(new Error('down'));
    render(page(5));
    expect(
      await screen.findByText(/The mailboxes could not be loaded\. You can still save/)
    ).toBeTruthy();
    type('Team name', 'Fixes');
    fireEvent.click(save());
    await screen.findByText('Saved.');
    expect(svc.setMailboxes).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Load mailboxes again' }));
    expect(await screen.findByLabelText('sales@shop.example')).toBeTruthy();
  });

  it('the single-team warning is for a newly ticked mailbox only', async () => {
    svc.listTeamMailboxes.mockResolvedValue(
      list(
        [
          { ...SALES, activeTeams: 1 },
          { ...HELP, activeTeams: 1 },
        ],
        { ...AI_ON, atSave: false }
      )
    );
    await renderPage();
    expect(screen.queryByText(/send all mail to one team/)).toBeNull();
    expect(screen.queryByText(/sends all mail to one team/)).toBeNull();
    tick('help@shop.example');
    expect(screen.getByText(/1 ticked mailbox sends all mail to one team today/)).toBeTruthy();
  });

  it('says when AI team choice is off', async () => {
    svc.listTeamMailboxes.mockResolvedValue(list([SALES], { ...AI_ON, atSave: false }));
    await renderPage();
    expect(screen.getByText(/AI team choice for new email is off here/)).toBeTruthy();
  });

  it('Try an email asks with the unsaved fields and the team id', async () => {
    svc.tryEmail.mockResolvedValue({
      team: { id: 5, name: 'Fixes', isDraft: true },
      sure: true,
      decidedBy: 'ai',
      aiState: 'used',
      aiAtSaveOn: true,
      draftOffered: false,
    });
    await renderPage();
    type('Team name', 'Fixes');
    fireEvent.click(screen.getByRole('button', { name: /^Try an email/ }));
    type('Email text', 'It broke');
    fireEvent.click(screen.getByRole('button', { name: 'Try this email' }));
    expect(await screen.findByText(/too many teams for the AI to consider this team/)).toBeTruthy();
    expect(svc.tryEmail.mock.calls[0][0]).toMatchObject({
      messageSourceId: 11,
      draft: {
        teamId: 5,
        name: 'Fixes',
        description: 'Repairs and warranty claims',
        exampleMessages: ['My lamp broke'],
      },
    });
  });

  it('another team starts with its own fields, not the edits of the first', async () => {
    const view = await renderPage();
    type('Team name', 'Fixes');
    view.rerender(page(6));
    expect(value('Team name')).toBe('Billing');
    expect(value('What does it handle?')).toBe('');
  });

  it('a refreshed team list keeps the edits and follows the rest', async () => {
    const view = await renderPage();
    type('Team name', 'Fixes');
    teamsState.data = [{ ...TEAM, name: 'Other', description: 'Changed by a colleague' }];
    view.rerender(page(5));
    expect(value('Team name')).toBe('Fixes');
    expect(value('What does it handle?')).toBe('Changed by a colleague');
  });
});

describe('TeamPage: leaving', () => {
  const back = () => fireEvent.click(screen.getByRole('link', { name: 'Back to Teams' }));
  const unload = () => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };

  it('opening Advanced and its tabs keeps the edits', async () => {
    svc.ruleSummary.mockResolvedValue([
      { flow: 'routing', total: 2, active: 2, neverFired: 0 },
      { flow: 'prompts', total: 1, active: 1, neverFired: null },
    ]);
    await renderPage();
    type('Team name', 'Fixes');
    openAdvanced();
    fireEvent.click(await screen.findByText('AI prompts (1)'));
    openAdvanced();
    expect(value('Team name')).toBe('Fixes');
  });

  it('with nothing unsaved, a link just leaves and a reload is not stopped', async () => {
    await renderPage();
    expect(unload()).toBe(false);
    back();
    expect(await screen.findByText('another page')).toBeTruthy();
  });

  it('unsaved changes: asks first; Keep editing stays, Discard leaves', async () => {
    await renderPage();
    type('Team name', 'Fixes');
    expect(unload()).toBe(true);
    back();
    const dialog = await screen.findByRole('alertdialog').catch(() => screen.getByRole('dialog'));
    expect(within(dialog).getByText('Discard changes?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(value('Team name')).toBe('Fixes');
    back();
    fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    expect(await screen.findByText('another page')).toBeTruthy();
    expect(unload()).toBe(false);
  });

  it('the stopped link does not load by itself; a click that opens a new tab is left alone', async () => {
    await renderPage();
    type('Team name', 'Fixes');
    const link = screen.getByRole('link', { name: 'Back to Teams' });
    fireEvent.click(link, { metaKey: true });
    fireEvent.click(link, { shiftKey: true });
    expect(screen.queryByText('Discard changes?')).toBeNull();
    expect(fireEvent.click(link)).toBe(false);
  });

  it('a link inside Advanced asks too', async () => {
    await renderPage();
    tick('help@shop.example');
    openAdvanced();
    fireEvent.click(await screen.findByRole('link', { name: 'Edit these rules in Settings' }));
    expect(await screen.findByText('Discard changes?')).toBeTruthy();
  });

  it('saved changes do not ask', async () => {
    await renderPage();
    type('Team name', 'Fixes');
    fireEvent.click(save());
    await screen.findByText('Saved.');
    back();
    expect(await screen.findByText('another page')).toBeTruthy();
  });
});

describe('TeamPage: Advanced', () => {
  it('holds the roles, the three buttons and the rules, closed at first', async () => {
    await renderPage();
    const names = ['Add rules from the library', 'Apply a preset', 'Save as preset'];
    for (const name of names) expect(screen.queryByRole('button', { name })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Edit these rules in Settings' })).toBeNull();
    openAdvanced();
    for (const name of names) expect(screen.getByRole('button', { name })).toBeTruthy();
    expect(screen.getByLabelText('Billing details')).toBeVisible();
    expect(await screen.findByRole('link', { name: 'Edit these rules in Settings' })).toBeTruthy();
  });
});
