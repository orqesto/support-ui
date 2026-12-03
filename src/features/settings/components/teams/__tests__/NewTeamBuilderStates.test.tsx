import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RolesHeldError } from '../../../services/teamBuilder.service';
import { apiError } from '@/test/apiError';
import type * as BuilderService from '../../../services/teamBuilder.service';
import {
  AI_ON,
  EMPTY_APPLY,
  LINKS,
  MAILBOXES,
  PRESET,
  SINGLE,
  blankNamed,
  create,
  item,
  newClient,
  openAdvanced,
  pickPresetAndName,
  renderBuilder,
  startFrom,
  type,
  untickAll,
} from './newTeamKit';

const svc = vi.hoisted(() => ({
  listPresets: vi.fn(),
  createFromPreset: vi.fn(),
  applyPreset: vi.fn(),
  applyItems: vi.fn(),
  listLibrary: vi.fn(),
  archivePreset: vi.fn(),
  listMailboxes: vi.fn(),
  setMailboxes: vi.fn(),
  tryEmail: vi.fn(),
}));
const dept = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('../../../services/teamBuilder.service', async (orig) => ({
  ...(await orig<typeof BuilderService>()),
  teamBuilderService: svc,
}));
vi.mock('@/services/department.service', () => ({ departmentService: dept }));

beforeEach(() => {
  vi.clearAllMocks();
  svc.listPresets.mockResolvedValue([PRESET]);
  svc.listMailboxes.mockResolvedValue({ mailboxes: MAILBOXES, aiChoice: AI_ON });
  svc.listLibrary.mockImplementation((params: { flow?: string; q?: string; page?: number }) =>
    Promise.resolve({
      items: params.flow === 'detection' ? [item(2, 'detection')] : [item(1, 'spam')],
      total: 120,
      page: params.page ?? 1,
      pageSize: 50,
      countsByFlow: { spam: 5, detection: 3, capability: 0 },
    })
  );
});

const AI_OFF = { atSave: false, waitingMail: true, aiAvailable: true };
const solo = (id: number) => ({
  id,
  label: `solo${id}@shop.example`,
  enabled: true,
  activeTeams: 1,
});
const list = (aiChoice: object | null, mailboxes: object[] = MAILBOXES) => ({
  mailboxes,
  aiChoice,
});
const why = () => document.getElementById('new-team-missing')?.textContent ?? null;
const create201 = () => dept.create.mockResolvedValue({ id: 7 });
const pickRule = async (flow: string) => {
  svc.listLibrary.mockResolvedValue({
    items: [item(5, flow)],
    total: 1,
    page: 1,
    pageSize: 50,
    countsByFlow: { [flow]: 1 },
  });
  openAdvanced();
  fireEvent.click(await screen.findByLabelText('Pick Rule 5'));
};

describe('NewTeamBuilder mailboxes', () => {
  const WHY_OFF =
    'Mailboxes that send all mail to one team are not ticked, because AI is not sorting new mail here. Tick one to share it with this team.';
  const WHY_UNKNOWN =
    'Mailboxes that send all mail to one team are not ticked. Tick one to share it with this team.';

  it.each([
    [AI_OFF, WHY_OFF],
    [null, WHY_UNKNOWN],
  ])(
    'AI %j: says why single-team mailboxes are not ticked, until all of them are',
    async (ai, text) => {
      svc.listMailboxes.mockResolvedValue(list(ai, [...MAILBOXES, solo(1), solo(2)]));
      renderBuilder();
      expect(await screen.findByText(text)).toBeTruthy();
      fireEvent.click(screen.getByLabelText('solo1@shop.example'));
      expect(screen.getByText(text)).toBeTruthy();
      fireEvent.click(screen.getByLabelText('solo2@shop.example'));
      expect(screen.queryByText(text)).toBeNull();
    }
  );

  it.each([
    ['AI on, unticked by hand', AI_ON, SINGLE],
    ['no single-team mailbox', AI_OFF, { ...SINGLE, activeTeams: 2 }],
    ['a switched-off one', AI_OFF, { ...SINGLE, enabled: false }],
  ])('says nothing about unticked mailboxes: %s', async (_name, ai, one) => {
    svc.listMailboxes.mockResolvedValue(list(ai, [...MAILBOXES, one]));
    renderBuilder();
    const box = await screen.findByLabelText(/solo@shop.example/);
    if ((box as HTMLInputElement).checked) fireEvent.click(box);
    expect(screen.queryByText(/are not ticked/)).toBeNull();
  });

  it('many single-team mailboxes: one box, a count and three names, not a live region', async () => {
    svc.listMailboxes.mockResolvedValue(list(AI_ON, [1, 2, 3, 4, 5].map(solo)));
    renderBuilder();
    const box = await screen.findByText(/to one team today/);
    expect(box.textContent).toBe(
      '5 ticked mailboxes send all mail to one team today (solo1@shop.example, solo2@shop.example, solo3@shop.example and 2 more). Adding this team means their mail is sorted between the teams.'
    );
    expect(box.closest('[aria-live], [role="status"], [role="alert"]')).toBeNull();
    expect(screen.getByLabelText('solo1@shop.example')).toHaveAccessibleDescription(
      /5 ticked mailboxes/
    );
  });

  it('the single-team count leaves out switched-off mailboxes', async () => {
    svc.listMailboxes.mockResolvedValue(list(AI_ON, [solo(1), { ...solo(2), enabled: false }]));
    renderBuilder();
    const off = await screen.findByLabelText(/solo2@shop.example/);
    if (!(off as HTMLInputElement).checked) fireEvent.click(off);
    expect(screen.getByText(/to one team today/).textContent).toMatch(/^1 ticked mailbox sends/);
    expect(screen.getByText(/to one team today/).textContent).not.toContain('solo2');
  });

  it('AI off: a mailbox unticked by hand is not called "not ticked, because AI is off"', async () => {
    svc.listMailboxes.mockResolvedValue(list(AI_OFF, [...MAILBOXES, solo(1)]));
    renderBuilder();
    expect(await screen.findByText(WHY_OFF)).toBeTruthy();
    const box = screen.getByLabelText('solo1@shop.example');
    fireEvent.click(box);
    fireEvent.click(box);
    expect(box).not.toBeChecked();
    expect(screen.queryByText(WHY_OFF)).toBeNull();
  });

  it('30 mailboxes: all ticked, all sent', async () => {
    dept.create.mockResolvedValue({ id: 9 });
    const many = Array.from({ length: 30 }, (_unused, at) => ({ ...solo(at + 1), activeTeams: 2 }));
    svc.listMailboxes.mockResolvedValue(list(AI_ON, many));
    renderBuilder();
    expect(await screen.findByLabelText('solo30@shop.example')).toBeChecked();
    expect(screen.getAllByRole('checkbox')).toHaveLength(30);
    type('Team name', 'Repairs');
    type('What does it handle?', 'Repairs and warranty claims');
    fireEvent.click(create());
    await waitFor(() => expect(dept.create).toHaveBeenCalled());
    expect(dept.create).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceLinks: many.map((one) => ({ messageSourceId: one.id })),
      })
    );
  });

  it('ticks all and none', async () => {
    renderBuilder();
    const sales = await screen.findByLabelText('sales@shop.example');
    fireEvent.click(screen.getByRole('button', { name: 'Untick all mailboxes' }));
    expect(sales).not.toBeChecked();
    expect(screen.getByText(/No mailbox is ticked, so this team/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Tick all mailboxes' }));
    for (const box of screen.getAllByRole('checkbox')) expect(box).toBeChecked();
  });

  it('a stale cached list sets no ticks: Create waits for the fresh one', async () => {
    const client = newClient();
    client.setQueryData(['team-builder-mailboxes'], list(AI_ON, [SINGLE]));
    let finish: (value: unknown) => void = () => undefined;
    svc.listMailboxes.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    renderBuilder(client);
    type('Team name', 'Repairs');
    expect(screen.queryByLabelText('solo@shop.example')).toBeNull();
    expect(why()).toBe('The mailboxes are loading.');
    expect(create()).toBeInactive();
    await act(() => {
      finish(list(AI_OFF, [SINGLE]));
      return Promise.resolve();
    });
    expect(await screen.findByLabelText('solo@shop.example')).not.toBeChecked();
  });

  it('a stale cached list does not stand in for a failed load', async () => {
    const client = newClient();
    client.setQueryData(['team-builder-mailboxes'], list(AI_ON, [SINGLE]));
    svc.listMailboxes.mockRejectedValue(await apiError(500));
    renderBuilder(client);
    expect(
      await screen.findByText(/The mailboxes could not be loaded. You can still/)
    ).toBeTruthy();
    expect(screen.queryByLabelText('solo@shop.example')).toBeNull();
  });

  it('a refetch never changes the ticks', async () => {
    const client = newClient();
    svc.listMailboxes.mockResolvedValue(list(AI_ON, [...MAILBOXES, SINGLE]));
    renderBuilder(client);
    expect(await screen.findByLabelText('solo@shop.example')).toBeChecked();
    svc.listMailboxes.mockResolvedValue(
      list(AI_OFF, [...MAILBOXES, SINGLE, solo(1), { ...solo(2), activeTeams: 3 }])
    );
    await act(() => client.refetchQueries({ queryKey: ['team-builder-mailboxes'] }));
    expect(await screen.findByLabelText('solo2@shop.example')).not.toBeChecked();
    expect(screen.getByLabelText('solo@shop.example')).toBeChecked();
    expect(screen.getByLabelText('sales@shop.example')).toBeChecked();
  });

  it('loading again shows progress, and Create waits for it', async () => {
    svc.listMailboxes.mockRejectedValueOnce(await apiError(500));
    renderBuilder();
    const again = await screen.findByRole('button', { name: 'Load mailboxes again' });
    type('Team name', 'Repairs');
    expect(create()).not.toBeInactive();
    svc.listMailboxes.mockReturnValue(new Promise(() => undefined));
    fireEvent.click(again);
    await waitFor(() => expect(why()).toBe('The mailboxes are loading.'));
    expect(create()).toBeInactive();
    // The pressed button stays, so the keyboard does not lose its place.
    expect(again.isConnected).toBe(true);
    expect(again).toBeInactive();
  });
});

describe('NewTeamBuilder create and done', () => {
  it('sends no slug: two names in another script both reach the backend as typed', async () => {
    create201();
    for (const name of ['Поддержка', 'Продажи']) {
      const { unmount } = renderBuilder();
      await blankNamed(name);
      fireEvent.click(create());
      await screen.findByTestId('new-team-done');
      unmount();
    }
    expect(dept.create.mock.calls.map(([body]) => (body as { name: string }).name)).toEqual([
      'Поддержка',
      'Продажи',
    ]);
    for (const [body] of dept.create.mock.calls) expect(body).not.toHaveProperty('slug');
  });

  it('a described team with only other rules is told that no rule brings mail', async () => {
    create201();
    svc.applyItems.mockResolvedValue(EMPTY_APPLY);
    renderBuilder();
    await blankNamed('Repairs');
    await pickRule('spam');
    fireEvent.click(create());
    expect(
      await screen.findByText(/This team has no routing rules\. AI team choice is on/)
    ).toBeTruthy();
    expect(screen.queryByText(/starts with rules only/)).toBeNull();
  });

  it('an undescribed team with only other rules is told that no mail reaches it', async () => {
    create201();
    svc.applyItems.mockResolvedValue(EMPTY_APPLY);
    renderBuilder();
    await blankNamed('Repairs', '');
    untickAll();
    await pickRule('spam');
    fireEvent.click(create());
    expect(await screen.findByText(/No routing rules came with it/)).toBeTruthy();
  });

  it.each([
    ['added', [], false],
    ['failed', [{ name: 'Rule 5', flow: 'routing', code: 'WRITE_FAILED' }], true],
  ])('a routing rule that %s', async (_name, failed, warned) => {
    create201();
    svc.applyItems.mockResolvedValue({ ...EMPTY_APPLY, failed });
    renderBuilder();
    await blankNamed('Repairs');
    await pickRule('routing');
    fireEvent.click(create());
    await screen.findByTestId('apply-result-summary');
    expect(screen.queryByText(/This team has no routing rules/) !== null).toBe(warned);
  });

  it('CONTROL: "starts with rules only" stays for a described team without the AI', async () => {
    svc.listMailboxes.mockResolvedValue(list(AI_OFF));
    create201();
    svc.applyItems.mockResolvedValue(EMPTY_APPLY);
    renderBuilder();
    await blankNamed('Repairs');
    await pickRule('routing');
    fireEvent.click(create());
    expect(await screen.findByText(/starts with rules only/)).toBeTruthy();
  });

  it('CONTROL: "starts with rules only" stays for an undescribed team with the AI on', async () => {
    create201();
    svc.applyItems.mockResolvedValue(EMPTY_APPLY);
    svc.setMailboxes.mockResolvedValue(undefined);
    renderBuilder();
    await blankNamed('Repairs', '');
    await pickRule('routing');
    fireEvent.click(create());
    expect(await screen.findByText(/starts with rules only/)).toBeTruthy();
  });

  it('a described team with no mailbox gets one true sentence', async () => {
    create201();
    renderBuilder();
    await blankNamed('Repairs');
    untickAll();
    fireEvent.click(create());
    const done = await screen.findByTestId('new-team-done');
    expect([...done.querySelectorAll('[role="status"]')].map((one) => one.textContent)).toEqual([
      'The team was created.',
      'This team has no mailbox, so no new mail reaches it. Link a mailbox to it, or move mail to it by hand.',
    ]);
  });

  it('the done screen goes by the mailboxes that were linked, not by a later list', async () => {
    const client = newClient();
    create201();
    renderBuilder(client);
    await blankNamed('Repairs');
    fireEvent.click(create());
    await screen.findByTestId('new-team-done');
    expect(dept.create.mock.calls[0][0]).toMatchObject({ sourceLinks: LINKS });
    svc.listMailboxes.mockResolvedValue(list(AI_ON, []));
    await act(() => client.refetchQueries({ queryKey: ['team-builder-mailboxes'] }));
    // The refetched list reaches the page a moment after the answer.
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(screen.queryByText(/has no mailbox/)).toBeNull();
  });

  it('a refusal says that nothing was created; a lost answer does not claim that', async () => {
    dept.create.mockRejectedValueOnce(await apiError(409, { error: 'Name is taken' }));
    dept.create.mockRejectedValueOnce(await apiError(500));
    renderBuilder();
    await blankNamed('Repairs');
    fireEvent.click(create());
    expect(await screen.findByText('Name is taken. Nothing was created.')).toBeTruthy();
    fireEvent.click(create());
    expect(await screen.findByText('The team could not be created.')).toBeTruthy();
    expect(screen.queryByText(/Nothing was created/)).toBeNull();
  });

  it('Keep it there says that nothing was created; Move it here sends the same team', async () => {
    const held = new RolesHeldError([{ role: 'generalRules', teamId: 1, teamName: 'Main' }]);
    svc.createFromPreset.mockRejectedValueOnce(held).mockRejectedValueOnce(held);
    renderBuilder();
    await pickPresetAndName();
    fireEvent.click(screen.getByRole('button', { name: 'Add an example' }));
    type('Example email 1', 'Where is my order?');
    fireEvent.click(create());
    fireEvent.click(await screen.findByRole('button', { name: 'Keep it there' }));
    expect(
      await screen.findByText('Nothing was created. The roles stay where they are.')
    ).toBeTruthy();
    fireEvent.click(create());
    expect(screen.queryByText(/Nothing was created/)).toBeNull();
    svc.createFromPreset.mockResolvedValue({
      team: { id: 9 },
      apply: EMPTY_APPLY,
      notice: null,
      warnings: [],
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Move it here' }));
    await screen.findByTestId('apply-result-summary');
    expect(svc.createFromPreset).toHaveBeenLastCalledWith({
      ...(svc.createFromPreset.mock.calls[0][0] as object),
      exampleMessages: ['Where is my order?'],
      sourceLinks: LINKS,
      moveRoles: true,
    });
  });

  it('a preset that disappears leaves its name and description', async () => {
    const client = newClient();
    renderBuilder(client);
    await startFrom('Support desk');
    svc.listPresets.mockResolvedValue([]);
    await act(() => client.refetchQueries({ queryKey: ['team-presets'] }));
    await waitFor(() => expect(screen.queryByTestId('chosen-preset')).toBeNull());
    expect(screen.getByLabelText('Team name')).toHaveValue('Support desk');
    expect(screen.getByLabelText('What does it handle?')).toHaveValue('Everyday support rules');
  });

  it('cuts long texts, says so, and never splits an emoji', async () => {
    const emoji = String.fromCodePoint(0x1f600);
    svc.listPresets.mockResolvedValue([{ ...PRESET, description: 'x'.repeat(499) + emoji }]);
    renderBuilder();
    await startFrom('Support desk');
    expect(screen.getByLabelText('What does it handle?')).toHaveValue('x'.repeat(499));
    type('What does it handle?', 'y'.repeat(499) + emoji);
    expect(screen.getByLabelText('What does it handle?')).toHaveValue('y'.repeat(499));
    expect(screen.getByText('It was cut to 499 characters.')).toBeTruthy();
    // CONTROL: one that just fits stays whole.
    type('What does it handle?', 'y'.repeat(498) + emoji);
    expect(screen.getByLabelText('What does it handle?')).toHaveValue('y'.repeat(498) + emoji);
    expect(screen.queryByText(/It was cut/)).toBeNull();
    type('Team name', 'n'.repeat(101));
    expect(screen.getByLabelText('Team name')).toHaveValue('n'.repeat(100));
    fireEvent.click(screen.getByRole('button', { name: 'Add an example' }));
    type('Example email 1', 'z'.repeat(1001));
    expect(screen.getByLabelText('Example email 1')).toHaveValue('z'.repeat(1000));
    expect(screen.getByText('It was cut to 1000 characters.')).toBeTruthy();
    expect(screen.getByText('1000 of 1000 characters')).toBeTruthy();
  });

  it('a typed name stays; one emptied by hand is filled again', async () => {
    renderBuilder();
    await screen.findByLabelText('sales@shop.example');
    type('Team name', 'Mine');
    type('What does it handle?', 'My words');
    await startFrom('Support desk');
    expect(screen.getByLabelText('Team name')).toHaveValue('Mine');
    expect(screen.getByLabelText('What does it handle?')).toHaveValue('My words');
    type('Team name', '');
    type('What does it handle?', '');
    await startFrom('Support desk');
    expect(screen.getByLabelText('Team name')).toHaveValue('Support desk');
    expect(screen.getByLabelText('What does it handle?')).toHaveValue('Everyday support rules');
  });

  it('the cut message goes with its example', async () => {
    renderBuilder();
    await screen.findByLabelText('sales@shop.example');
    const add = () => fireEvent.click(screen.getByRole('button', { name: 'Add an example' }));
    add();
    type('Example email 1', 'z'.repeat(1001));
    add();
    type('Example email 2', 'short');
    fireEvent.click(screen.getByRole('button', { name: 'Remove example email 1' }));
    expect(screen.getByLabelText('Example email 1')).toHaveValue('short');
    expect(screen.queryByText(/It was cut/)).toBeNull();
  });

  it('the try panel says whether the mailboxes are loading or failed', async () => {
    let fail: (err: unknown) => void = () => undefined;
    svc.listMailboxes.mockReturnValue(new Promise((_resolve, reject) => (fail = reject)));
    renderBuilder();
    fireEvent.click(screen.getByRole('button', { name: /^Try an email/ }));
    const tryIt = screen.getByRole('button', { name: 'Try this email' });
    expect(tryIt).toHaveAccessibleDescription('The mailboxes are loading.');
    const err = await apiError(500);
    await act(() => {
      fail(err);
      return Promise.resolve();
    });
    await waitFor(() =>
      expect(tryIt).toHaveAccessibleDescription('The mailboxes could not be loaded.')
    );
  });

  it('coming back after a failed load: Create waits for the new answer', async () => {
    const client = newClient();
    client.setQueryData(['team-builder-mailboxes'], list(AI_ON));
    svc.listMailboxes.mockRejectedValueOnce(await apiError(500));
    const first = renderBuilder(client);
    await screen.findByText(/The mailboxes could not be loaded. You can still/);
    first.unmount();
    svc.listMailboxes.mockReturnValue(new Promise(() => undefined));
    renderBuilder(client);
    type('Team name', 'Repairs');
    expect(why()).toBe('The mailboxes are loading.');
    expect(create()).toBeInactive();
  });
});

describe('NewTeamBuilder leaving', () => {
  const unload = () => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };

  it('an untouched page is left without a question', async () => {
    renderBuilder();
    await screen.findByLabelText('sales@shop.example');
    expect(unload()).toBe(false);
  });

  it.each([
    ['a name', () => type('Team name', 'Repairs')],
    ['a description', () => type('What does it handle?', 'Repairs')],
    [
      'an example',
      () => {
        fireEvent.click(screen.getByRole('button', { name: 'Add an example' }));
        type('Example email 1', 'It broke');
      },
    ],
    ['a tick', () => fireEvent.click(screen.getByLabelText('sales@shop.example'))],
    ['a preset', () => startFrom('Support desk')],
    [
      'a preset with its texts emptied',
      async () => {
        await startFrom('Support desk');
        type('Team name', '');
        type('What does it handle?', '');
      },
    ],
    ['a color', () => type('Team color', '#112233')],
    [
      'a library rule',
      async () => {
        openAdvanced();
        fireEvent.click(await screen.findByRole('switch', { name: 'Pick Rule 1' }));
      },
    ],
  ])('%s: a reload asks first', async (_what, change) => {
    renderBuilder();
    await screen.findByLabelText('sales@shop.example');
    await Promise.resolve(change());
    expect(unload()).toBe(true);
  });

  it('a link on the page asks, in words for a new team', async () => {
    renderBuilder();
    await screen.findByLabelText('sales@shop.example');
    type('Team name', 'Repairs');
    const link = document.createElement('a');
    link.setAttribute('href', '/elsewhere');
    screen.getByTestId('new-team-form').append(link);
    fireEvent.click(link);
    expect(
      await screen.findByText(
        'This team is not created yet. Leaving now discards what you entered.'
      )
    ).toBeTruthy();
  });

  it('a created team, or one that may exist, is left without a question', async () => {
    dept.create.mockResolvedValueOnce({});
    renderBuilder();
    await blankNamed('Repairs');
    fireEvent.click(create());
    await screen.findByText(/was probably created/);
    expect(unload()).toBe(false);
  });

  it('the done screen does not ask', async () => {
    dept.create.mockResolvedValueOnce({ id: 9 });
    renderBuilder();
    await blankNamed('Repairs');
    fireEvent.click(create());
    await screen.findByTestId('new-team-done');
    expect(unload()).toBe(false);
  });
});
