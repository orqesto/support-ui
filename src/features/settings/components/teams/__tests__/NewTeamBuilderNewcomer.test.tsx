import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as BuilderService from '../../../services/teamBuilder.service';
import { PRESET_COLORS } from '../../presetColors';
import {
  AI_ON,
  EMPTY_APPLY,
  LINKS,
  MAILBOXES,
  PRESET,
  blankNamed,
  create,
  item,
  newClient,
  openAdvanced,
  pickPresetAndName,
  renderBuilder,
  type,
} from './newTeamKit';

/** What a newcomer stumbled over in the New team page. */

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
const dept = vi.hoisted(() => ({ create: vi.fn(), getAll: vi.fn() }));
vi.mock('../../../services/teamBuilder.service', async (orig) => ({
  ...(await orig<typeof BuilderService>()),
  teamBuilderService: svc,
}));
vi.mock('@/services/department.service', () => ({ departmentService: dept }));

const AI_OFF = { atSave: false, waitingMail: false, aiAvailable: true };
const team = (id: number, color: string | null, active = true) => ({
  id,
  name: `Team ${id}`,
  color,
  active,
});

beforeEach(() => {
  vi.clearAllMocks();
  svc.listPresets.mockResolvedValue([PRESET]);
  svc.listMailboxes.mockResolvedValue({ mailboxes: MAILBOXES, aiChoice: AI_ON });
  svc.applyItems.mockResolvedValue(EMPTY_APPLY);
  svc.listLibrary.mockResolvedValue({
    items: [item(1, 'spam')],
    total: 1,
    page: 1,
    pageSize: 50,
    countsByFlow: { spam: 1 },
  });
  dept.create.mockResolvedValue({ id: 50, name: 'Repairs' });
  dept.getAll.mockResolvedValue([]);
});

const makeTeam = async () => {
  await blankNamed('Repairs');
  fireEvent.click(create());
  return screen.findByTestId('new-team-done');
};
const colorSent = () => (dept.create.mock.calls[0]?.[0] as { color: string }).color;

describe('New team: after it is created', () => {
  it('Add another team gives an empty form, a fresh mailbox list and the focus on the name', async () => {
    renderBuilder();
    await makeTeam();
    const calls = svc.listMailboxes.mock.calls.length;
    const fresh = { id: 99, label: 'new@shop.example', enabled: true, activeTeams: 2 };
    svc.listMailboxes.mockResolvedValue({ mailboxes: [fresh], aiChoice: AI_ON });
    fireEvent.click(screen.getByRole('button', { name: 'Add another team' }));
    expect(screen.getByLabelText('Team name')).toHaveValue('');
    expect(screen.getByLabelText('Team name')).toHaveFocus();
    expect(screen.getByLabelText('What does it handle?')).toHaveValue('');
    expect(await screen.findByLabelText('new@shop.example')).toBeChecked();
    expect(screen.queryByLabelText('sales@shop.example')).toBeNull();
    expect(svc.listMailboxes.mock.calls.length).toBe(calls + 1);
  });

  it('a first visit does not take the focus', () => {
    renderBuilder();
    expect(screen.getByLabelText('Team name')).not.toHaveFocus();
  });

  it('Back to Teams goes to the list', async () => {
    renderBuilder();
    await makeTeam();
    fireEvent.click(screen.getByRole('button', { name: 'Back to Teams' }));
    expect(await screen.findByText('settings #teams')).toBeTruthy();
  });
});

describe('New team: what the done text says about the AI', () => {
  const STARTS = /can start getting mail/;
  const WHEN_ON = /when that is on/;
  it('on', async () => {
    renderBuilder();
    const done = await makeTeam();
    expect(
      within(done).getByText(/AI team choice is on, so this team can start getting mail\./)
    ).toBeTruthy();
    expect(within(done).queryByText(WHEN_ON)).toBeNull();
  });

  it('off', async () => {
    svc.listMailboxes.mockResolvedValue({ mailboxes: MAILBOXES, aiChoice: AI_OFF });
    renderBuilder();
    const done = await makeTeam();
    expect(
      within(done).getByText(
        'This team has no routing rules and AI team choice is off here, so it gets mail only when someone moves it to the team. Add routing rules on its page.'
      )
    ).toBeTruthy();
    expect(within(done).queryByText(WHEN_ON)).toBeNull();
    expect(within(done).queryByText(STARTS)).toBeNull();
  });

  it('off for new mail, but the AI looks at waiting mail', async () => {
    const aiChoice = { ...AI_OFF, waitingMail: true };
    svc.listMailboxes.mockResolvedValue({ mailboxes: MAILBOXES, aiChoice });
    renderBuilder();
    const done = await makeTeam();
    expect(within(done).getByText(/only at mail that waits in Needs Routing/)).toBeTruthy();
    expect(within(done).queryByText(/only through its rules/)).toBeNull();
  });

  it.each([
    [true, true],
    [true, false],
    [false, true],
  ])('the AI is not available (atSave %s, waitingMail %s)', async (atSave, waitingMail) => {
    const aiChoice = { atSave, waitingMail, aiAvailable: false };
    svc.listMailboxes.mockResolvedValue({ mailboxes: MAILBOXES, aiChoice });
    renderBuilder();
    expect(
      await screen.findByText(
        'AI is not available here, so this team gets mail only through its rules, or when someone moves it. Add rules under Advanced.'
      )
    ).toBeTruthy();
    const done = await makeTeam();
    expect(
      within(done).getByText(
        'This team has no routing rules and AI is not available here, so it gets mail only when someone moves it to the team. Add routing rules on its page.'
      )
    ).toBeTruthy();
    expect(within(done).queryByText(/is off here|Needs Routing/)).toBeNull();
  });

  it('unknown keeps the general sentence', async () => {
    svc.listMailboxes.mockResolvedValue({ mailboxes: MAILBOXES, aiChoice: null });
    renderBuilder();
    expect(within(await makeTeam()).getByText(WHEN_ON)).toBeTruthy();
  });

  it('the same text when only other rules came with the team', async () => {
    renderBuilder();
    await blankNamed('Repairs');
    openAdvanced();
    fireEvent.click(await screen.findByRole('switch', { name: 'Pick Rule 1' }));
    fireEvent.click(create());
    expect(await screen.findByTestId('apply-result-summary')).toBeTruthy();
    expect(screen.getByText(STARTS)).toBeTruthy();
  });

  it.each([
    ['on', AI_ON],
    ['off', AI_OFF],
    ['unknown', null],
  ])('every ticked mailbox switched off, AI %s: says no mail yet', async (_name, aiChoice) => {
    svc.listMailboxes.mockResolvedValue({ mailboxes: MAILBOXES, aiChoice });
    renderBuilder();
    await blankNamed('Repairs');
    fireEvent.click(screen.getByRole('button', { name: 'Untick all mailboxes' }));
    fireEvent.click(screen.getByLabelText(/old@shop\.example/));
    fireEvent.click(create());
    const done = await screen.findByTestId('new-team-done');
    expect(within(done).getByText(/Every ticked mailbox is switched off/)).toBeTruthy();
    expect(within(done).queryByText(STARTS)).toBeNull();
  });

  it('one ticked mailbox on: no switched-off warning', async () => {
    renderBuilder();
    await blankNamed('Repairs');
    fireEvent.click(screen.getByLabelText(/old@shop\.example/));
    fireEvent.click(create());
    const done = await screen.findByTestId('new-team-done');
    expect(within(done).queryByText(/Every ticked mailbox/)).toBeNull();
  });
});

describe('New team: the form explains itself', () => {
  const OVER = 'The AI reads the first 400 characters. The rest is kept for people.';
  it('says when the description is longer than the AI reads', () => {
    renderBuilder();
    type('What does it handle?', `  ${'x'.repeat(400)}  `);
    expect(screen.queryByText(OVER)).toBeNull();
    type('What does it handle?', 'x'.repeat(401));
    expect(screen.getByText(OVER)).toBeTruthy();
  });

  it('says nothing about rules until one is picked', async () => {
    renderBuilder();
    await blankNamed('Repairs');
    expect(screen.queryByText(/^\d+ rules? picked$/)).toBeNull();
    openAdvanced();
    fireEvent.click(await screen.findByRole('switch', { name: 'Pick Rule 1' }));
    expect(screen.getByText('1 rule picked')).toBeTruthy();
  });

  it('explains Blank', () => {
    renderBuilder();
    expect(
      screen.getByText('Blank is fine. A ready-made team fills in the fields for you.')
    ).toBeTruthy();
  });
});

describe('New team: the color', () => {
  const start = async (teams: ReturnType<typeof team>[]) => {
    dept.getAll.mockResolvedValue(teams);
    renderBuilder(newClient());
    await waitFor(() => expect(dept.getAll).toHaveBeenCalled());
    await blankNamed('Repairs');
    openAdvanced();
    return screen.getByLabelText('Team color');
  };

  it('is the first of the palette no team uses, switched-off teams counted', async () => {
    const input = await start([
      team(1, PRESET_COLORS[0].toUpperCase()),
      team(2, PRESET_COLORS[1], false),
    ]);
    await waitFor(() => expect(input).toHaveValue(PRESET_COLORS[2]));
    fireEvent.click(create());
    await screen.findByTestId('new-team-done');
    expect(colorSent()).toBe(PRESET_COLORS[2]);
    expect(dept.getAll.mock.calls[0]?.[0]).toBe(true);
  });

  it('counts a team without a color as the one it is shown in', async () => {
    const input = await start([team(1, null)]);
    await waitFor(() => expect(input).toHaveValue(PRESET_COLORS[1]));
  });

  it('reuses the least used one when all are taken', async () => {
    const all = PRESET_COLORS.map((color, at) => team(at + 1, color));
    const input = await start([...all, team(98, PRESET_COLORS[0]), team(99, PRESET_COLORS[1])]);
    await waitFor(() => expect(input).toHaveValue(PRESET_COLORS[2]));
  });

  it('a suggested color is not an unsaved change', async () => {
    dept.getAll.mockResolvedValue([team(1, PRESET_COLORS[0])]);
    renderBuilder();
    openAdvanced();
    await waitFor(() => expect(screen.getByLabelText('Team color')).toHaveValue(PRESET_COLORS[1]));
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });

  it('keeps the color the admin chose', async () => {
    const input = await start([team(1, PRESET_COLORS[0])]);
    fireEvent.change(input, { target: { value: '#123456' } });
    fireEvent.click(create());
    await screen.findByTestId('new-team-done');
    expect(colorSent()).toBe('#123456');
  });
});

describe('New team: switched-off mailboxes after a failure', () => {
  const OFF = /Every ticked mailbox is switched off/;
  const tickOnlyOff = () => {
    fireEvent.click(screen.getByRole('button', { name: 'Untick all mailboxes' }));
    fireEvent.click(screen.getByLabelText(/old@shop\.example/));
  };
  const pickRouting = async () => {
    openAdvanced();
    fireEvent.click(await screen.findByRole('switch', { name: 'Pick Rule 1' }));
  };
  const makeWithRule = async (description: string) => {
    svc.listLibrary.mockResolvedValue({
      items: [item(1, 'routing')],
      total: 1,
      page: 1,
      pageSize: 50,
      countsByFlow: { routing: 1 },
    });
    renderBuilder();
    await blankNamed('Repairs', description);
    tickOnlyOff();
    await pickRouting();
    fireEvent.click(create());
    return screen.findByTestId('new-team-done');
  };

  it('says nothing about them when linking failed', async () => {
    svc.setMailboxes.mockRejectedValue(new Error('no'));
    const done = await makeWithRule('');
    expect(within(done).getByText(/its mailboxes could not be linked/)).toBeTruthy();
    expect(within(done).queryByText(OFF)).toBeNull();
  });

  it('says nothing about them when the rules failed, so nothing was linked', async () => {
    svc.applyItems.mockRejectedValue(new Error('no'));
    const done = await makeWithRule('');
    expect(within(done).getByText(/Its mailboxes are not linked/)).toBeTruthy();
    expect(within(done).queryByText(OFF)).toBeNull();
  });

  it('warns when they were linked and only the rules failed', async () => {
    svc.applyItems.mockRejectedValue(new Error('no'));
    const done = await makeWithRule('Repairs and warranty claims');
    expect(within(done).getByText(/its rules could not be added/)).toBeTruthy();
    expect(within(done).getByText(OFF)).toBeTruthy();
  });

  it('warns when they were linked after the rules', async () => {
    svc.setMailboxes.mockResolvedValue(undefined);
    expect(within(await makeWithRule('')).getByText(OFF)).toBeTruthy();
  });
});

describe('New team: the second team', () => {
  const another = () => fireEvent.click(screen.getByRole('button', { name: 'Add another team' }));
  const shownColor = () => {
    openAdvanced();
    return screen.getByLabelText('Team color');
  };

  it.each([
    ['slow', () => new Promise(() => undefined)],
    ['failed', () => Promise.reject(new Error('down'))],
  ])('takes another color while the team list is %s', async (_name, answer) => {
    dept.getAll.mockImplementation(answer);
    renderBuilder();
    await makeTeam();
    expect(colorSent()).toBe(PRESET_COLORS[0]);
    another();
    expect(shownColor()).toHaveValue(PRESET_COLORS[1]);
  });

  it('also while the refreshed list is on its way, and for a third team', async () => {
    dept.getAll
      .mockResolvedValueOnce([team(1, PRESET_COLORS[0])])
      .mockImplementation(() => new Promise(() => undefined));
    renderBuilder();
    await waitFor(() => expect(dept.getAll).toHaveBeenCalled());
    await makeTeam();
    another();
    dept.create.mockResolvedValue({ id: 51, name: 'Repairs' });
    await makeTeam();
    another();
    expect(shownColor()).toHaveValue(PRESET_COLORS[3]);
  });

  it('counts the created team once when the list has it', async () => {
    const others = PRESET_COLORS.slice(1).map((color, at) => team(at + 1, color));
    dept.getAll.mockResolvedValue(others);
    renderBuilder();
    await waitFor(() => expect(dept.getAll).toHaveBeenCalled());
    dept.getAll.mockResolvedValue([...others, team(50, PRESET_COLORS[0])]);
    await makeTeam();
    another();
    const input = shownColor();
    await waitFor(() => expect(dept.getAll).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(input).toHaveValue(PRESET_COLORS[0]));
  });

  it('remembers the color the team was made with when the list changes after', async () => {
    renderBuilder();
    await waitFor(() => expect(dept.getAll).toHaveBeenCalled());
    // A colleague's team; ours is not in this answer.
    dept.getAll.mockResolvedValue([team(1, PRESET_COLORS[0])]);
    await makeTeam();
    await waitFor(() => expect(dept.getAll).toHaveBeenCalledTimes(2));
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    another();
    expect(shownColor()).toHaveValue(PRESET_COLORS[1]);
  });

  it('a team from a preset also takes its color', async () => {
    svc.createFromPreset.mockResolvedValue({
      team: { id: 50 },
      apply: EMPTY_APPLY,
      notice: null,
      warnings: [],
    });
    renderBuilder();
    await pickPresetAndName();
    fireEvent.click(create());
    await screen.findByTestId('new-team-done');
    another();
    expect(screen.queryByTestId('chosen-preset')).toBeNull();
    expect(screen.getByLabelText('What does it handle?')).toHaveValue('');
    expect(shownColor()).toHaveValue(PRESET_COLORS[1]);
  });

  it('starts with nothing of the first one, and creates only what it was given', async () => {
    svc.applyItems.mockRejectedValue(new Error('no'));
    renderBuilder();
    await blankNamed('Repairs');
    fireEvent.click(screen.getByRole('button', { name: /Add an example/ }));
    type('Example email 1', 'My lamp broke');
    openAdvanced();
    fireEvent.change(screen.getByLabelText('Team color'), { target: { value: '#123456' } });
    fireEvent.click(await screen.findByRole('switch', { name: 'Pick Rule 1' }));
    const openTry = () => fireEvent.click(screen.getByRole('button', { name: /^Try an email/ }));
    openTry();
    type('Subject', 'Lamp');
    type('Email text', 'It is broken');
    fireEvent.click(create());
    await screen.findByText(/its rules could not be added/);
    another();
    expect(screen.queryByText(/could not be added/)).toBeNull();
    expect(screen.queryByLabelText('Example email 1')).toBeNull();
    expect(screen.queryByText(/rules? picked$/)).toBeNull();
    openTry();
    expect(screen.getByLabelText('Subject')).toHaveValue('');
    expect(screen.getByLabelText('Email text')).toHaveValue('');
    expect(shownColor()).toHaveValue(PRESET_COLORS[0]);
    expect(await screen.findByRole('switch', { name: 'Pick Rule 1' })).not.toBeChecked();
    dept.create.mockResolvedValue({ id: 51, name: 'Billing' });
    await blankNamed('Billing', 'Invoices and refunds');
    fireEvent.click(create());
    await screen.findByTestId('new-team-done');
    expect(dept.create).toHaveBeenCalledTimes(2);
    expect(dept.create.mock.calls[1]?.[0]).toEqual({
      name: 'Billing',
      color: PRESET_COLORS[0],
      description: 'Invoices and refunds',
      sourceLinks: LINKS,
    });
    expect(svc.applyItems).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Open the team' }));
    expect(await screen.findByText(/settings\/teams\/51/)).toBeTruthy();
  });
});
