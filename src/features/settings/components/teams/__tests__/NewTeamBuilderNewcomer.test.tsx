import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as BuilderService from '../../../services/teamBuilder.service';
import { PRESET_COLORS } from '../../presetColors';
import {
  AI_ON,
  EMPTY_APPLY,
  MAILBOXES,
  PRESET,
  blankNamed,
  create,
  item,
  newClient,
  openAdvanced,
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
  const STARTS = /starts getting mail/;
  const WHEN_ON = /when that is on/;
  it('on', async () => {
    renderBuilder();
    const done = await makeTeam();
    expect(
      within(done).getByText(/AI team choice is on, so this team starts getting mail\./)
    ).toBeTruthy();
    expect(within(done).queryByText(WHEN_ON)).toBeNull();
  });

  it('off', async () => {
    svc.listMailboxes.mockResolvedValue({ mailboxes: MAILBOXES, aiChoice: AI_OFF });
    renderBuilder();
    const done = await makeTeam();
    expect(
      within(done).getByText(
        /AI team choice is off here, so this team gets mail only through its rules, or when someone moves it\./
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
