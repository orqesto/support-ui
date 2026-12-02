import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError } from '@/test/apiError';
import { listOptions } from '@/test/chooseOption';
import type * as BuilderService from '../../../services/teamBuilder.service';
import {
  PRESET,
  EMPTY_APPLY,
  item,
  renderBuilder,
  type,
  startFrom,
  blankNamed,
  openAdvanced,
  create,
  untickAll,
  MAILBOXES,
  pickPresetAndName,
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
const ai = vi.hoisted(() => ({ getProviders: vi.fn() }));
vi.mock('@/services/ai.service', () => ({ aiService: ai }));
const dept = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('../../../services/teamBuilder.service', async (orig) => ({
  ...(await orig<typeof BuilderService>()),
  teamBuilderService: svc,
}));
vi.mock('@/services/department.service', () => ({ departmentService: dept }));

beforeEach(() => {
  vi.clearAllMocks();
  svc.listPresets.mockResolvedValue([PRESET]);
  svc.listMailboxes.mockResolvedValue(MAILBOXES);
  ai.getProviders.mockResolvedValue({ success: true, data: { enabled: [{}], available: [] } });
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

describe('NewTeamBuilder, plain words', () => {
  const create201 = () => dept.create.mockResolvedValue({ id: 7 });
  const why = () => document.getElementById('new-team-missing')?.textContent ?? null;

  it('shows the fields in order, Blank first, Advanced closed', async () => {
    renderBuilder();
    await screen.findByLabelText('sales@shop.example');
    const order = [
      screen.getByLabelText('Team name'),
      screen.getByLabelText('What does it handle?'),
      screen.getByRole('group', { name: 'Example emails' }),
      screen.getByRole('group', { name: 'Mailboxes' }),
      screen.getByRole('combobox', { name: 'Start from' }),
      screen.getByRole('button', { name: /^Advanced/ }),
      screen.getByRole('button', { name: /^Try an email/ }),
      create(),
    ];
    order
      .slice(1)
      .forEach((node, at) =>
        expect(
          order[at].compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING
        ).toBeTruthy()
      );
    expect(screen.getByRole('button', { name: /^Advanced/ })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
    expect(svc.listLibrary).not.toHaveBeenCalled();
    expect(await listOptions(screen.getByRole('combobox', { name: 'Start from' }))).toEqual([
      'Blank',
      'Support desk',
    ]);
  });

  it('says the reading limits and caps the text', async () => {
    renderBuilder();
    await screen.findByLabelText('sales@shop.example');
    const text = screen.getByLabelText('What does it handle?');
    expect(text).toHaveAttribute('maxlength', '500');
    expect(text).toHaveAccessibleDescription(/first 400 characters/);
    fireEvent.click(screen.getByRole('button', { name: 'Add an example' }));
    const example = screen.getByLabelText('Example email 1');
    expect(example).toHaveAttribute('maxlength', '1000');
    expect(example).toHaveAccessibleDescription(/first 200 characters/);
    expect(example).toHaveFocus();
  });

  it('sends description, cleaned examples and the ticked mailboxes in one create', async () => {
    create201();
    renderBuilder();
    await blankNamed('Repairs', '  Repairs and spare parts  ');
    const add = () => fireEvent.click(screen.getByRole('button', { name: 'Add an example' }));
    add();
    type('Example email 1', ' my drill broke ');
    add();
    type('Example email 2', 'my drill broke');
    add();
    expect(screen.queryByRole('button', { name: 'Add an example' })).toBeNull();
    fireEvent.click(screen.getByLabelText('help@shop.example'));
    fireEvent.click(create());
    await screen.findByTestId('new-team-done');
    expect(dept.create).toHaveBeenCalledWith({
      name: 'Repairs',
      slug: 'repairs',
      color: expect.any(String) as string,
      description: 'Repairs and spare parts',
      exampleMessages: ['my drill broke'],
      sourceLinks: [{ messageSourceId: 11 }],
    });
    expect(svc.setMailboxes).not.toHaveBeenCalled();
    expect(screen.getByText(/It gets mail the AI team choice sends to it/)).toBeTruthy();
  });

  it('removing an example keeps the others and moves the keyboard to Add', async () => {
    renderBuilder();
    await screen.findByLabelText('sales@shop.example');
    const add = () => fireEvent.click(screen.getByRole('button', { name: 'Add an example' }));
    add();
    type('Example email 1', 'first');
    add();
    type('Example email 2', 'second');
    fireEvent.click(screen.getByRole('button', { name: 'Remove example email 1' }));
    expect(screen.getByLabelText('Example email 1')).toHaveValue('second');
    expect(screen.queryByLabelText('Example email 2')).toBeNull();
    expect(screen.getByRole('button', { name: 'Add an example' })).toHaveFocus();
  });

  it('ticks the mailboxes that are on, marks the others, and warns when mail cannot come', async () => {
    renderBuilder();
    expect(await screen.findByLabelText('sales@shop.example')).toBeChecked();
    expect(screen.getByLabelText('help@shop.example')).toBeChecked();
    const off = screen.getByLabelText(/old@shop.example/);
    expect(off).not.toBeChecked();
    expect(screen.getByText('Switched off')).toBeTruthy();
    expect(screen.queryByText(/will get no new mail/)).toBeNull();
    untickAll();
    expect(screen.getByText(/No mailbox is ticked, so this team/)).toBeTruthy();
    fireEvent.click(off);
    expect(screen.getByText(/Every ticked mailbox is switched off/)).toBeTruthy();
    fireEvent.click(screen.getByLabelText('sales@shop.example'));
    expect(screen.queryByText(/will get no new mail/)).toBeNull();
  });

  it('says why Create waits: a name, then a description, rules or no mailbox', async () => {
    create201();
    renderBuilder();
    await screen.findByLabelText('sales@shop.example');
    expect(why()).toBe('Enter a team name.');
    type('Team name', 'Repairs');
    expect(why()).toMatch(/at least 10 characters/);
    expect(create()).toHaveAccessibleDescription(/at least 10 characters/);
    type('What does it handle?', '123456789 ');
    expect(create()).toBeInactive();
    fireEvent.click(create());
    expect(dept.create).not.toHaveBeenCalled();
    type('What does it handle?', '1234567890');
    expect(why()).toBeNull();
    type('What does it handle?', 'short');
    untickAll();
    fireEvent.click(create());
    await screen.findByTestId('new-team-done');
    expect(dept.create.mock.calls[0][0]).not.toHaveProperty('sourceLinks');
    expect(screen.getByText(/No mailbox is linked/)).toBeTruthy();
  });

  const tickRoutingRule = async () => {
    svc.listLibrary.mockResolvedValue({
      items: [item(5, 'routing')],
      total: 1,
      page: 1,
      pageSize: 50,
      countsByFlow: { routing: 1 },
    });
    openAdvanced();
    fireEvent.click(await screen.findByLabelText('Pick Rule 5'));
  };

  it('a routing rule allows links without a description: create, rules, then mailboxes', async () => {
    create201();
    svc.applyItems.mockResolvedValue(EMPTY_APPLY);
    svc.setMailboxes.mockResolvedValue(undefined);
    renderBuilder();
    await blankNamed('Repairs', '');
    await tickRoutingRule();
    fireEvent.click(create());
    await screen.findByTestId('apply-result-summary');
    expect(dept.create.mock.calls[0][0]).not.toHaveProperty('sourceLinks');
    expect(svc.setMailboxes).toHaveBeenCalledWith(7, [11, 12]);
    expect(svc.applyItems.mock.invocationCallOrder[0]).toBeLessThan(
      svc.setMailboxes.mock.invocationCallOrder[0]
    );
    expect(dept.create).toHaveBeenCalledTimes(1);
  });

  it('a rule of another flow does not allow links', async () => {
    renderBuilder();
    await blankNamed('Repairs', '');
    openAdvanced();
    fireEvent.click(await screen.findByLabelText('Pick Rule 1'));
    expect(create()).toBeInactive();
  });

  it('unticking the routing rule blocks the links again', async () => {
    renderBuilder();
    await blankNamed('Repairs', '');
    await tickRoutingRule();
    expect(create()).not.toBeInactive();
    fireEvent.click(screen.getByLabelText('Pick Rule 5'));
    expect(create()).toBeInactive();
  });

  it('mailboxes that cannot be linked after the create: says the team exists, no second create', async () => {
    create201();
    svc.applyItems.mockResolvedValue(EMPTY_APPLY);
    svc.setMailboxes.mockRejectedValue(
      await apiError(400, { error: 'Describe it first', code: 'TEAM_NEEDS_RULE_OR_DESCRIPTION' })
    );
    renderBuilder();
    await blankNamed('Repairs', '');
    await tickRoutingRule();
    fireEvent.click(create());
    expect(
      await screen.findByText(
        'The team was created, but its mailboxes could not be linked. Describe it first.'
      )
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open the team' })).toBeTruthy();
  });

  it('a blank create answered without the team says it was probably created and blocks a second', async () => {
    dept.create.mockResolvedValue(undefined);
    renderBuilder();
    await blankNamed('Repairs');
    fireEvent.click(create());
    expect(await screen.findByText(/The team was probably created/)).toBeTruthy();
    expect(create()).toBeInactive();
    fireEvent.click(create());
    expect(dept.create).toHaveBeenCalledTimes(1);
  });

  it('a preset fills only what was not typed, and blank takes it back', async () => {
    renderBuilder();
    await startFrom('Support desk');
    expect(screen.getByLabelText('Team name')).toHaveValue('Support desk');
    expect(screen.getByLabelText('What does it handle?')).toHaveValue('Everyday support rules');
    await startFrom('Blank');
    expect(screen.getByLabelText('Team name')).toHaveValue('');
    type('What does it handle?', 'My own words');
    await startFrom('Support desk');
    expect(screen.getByLabelText('Team name')).toHaveValue('Support desk');
    expect(screen.getByLabelText('What does it handle?')).toHaveValue('My own words');
    // Emptied by hand: stays empty until a preset is picked again.
    type('Team name', '');
    expect(screen.getByLabelText('Team name')).toHaveValue('');
    await startFrom('Blank');
    await startFrom('Support desk');
    expect(screen.getByLabelText('Team name')).toHaveValue('Support desk');
  });

  it('a preset with routing rules needs no description; one without says so', async () => {
    svc.listPresets.mockResolvedValue([
      { ...PRESET, description: '' },
      { ...PRESET, id: 4, name: 'Routed desk', description: '', flowCounts: { routing: 2 } },
    ]);
    renderBuilder();
    await startFrom('Support desk');
    expect(why()).toMatch(/this preset has no routing rules/);
    await startFrom('Routed desk');
    expect(why()).toBeNull();
  });

  it('a described team from a preset without routing rules is not told that no mail reaches it', async () => {
    svc.createFromPreset.mockResolvedValue({
      team: { id: 9 },
      apply: EMPTY_APPLY,
      notice: null,
      warnings: ['NO_ROUTING_RULES'],
    });
    renderBuilder();
    await pickPresetAndName();
    fireEvent.click(create());
    expect(await screen.findByText(/It gets mail the AI team choice sends to it/)).toBeTruthy();
    expect(screen.queryByText(/no mail reaches this team/)).toBeNull();
  });

  it('mailboxes that cannot be read: says so, can be read again, and Create still works', async () => {
    svc.listMailboxes.mockRejectedValueOnce(await apiError(500));
    create201();
    renderBuilder();
    await screen.findByText(/The mailboxes could not be loaded/);
    type('Team name', 'Repairs');
    expect(create()).not.toBeInactive();
    fireEvent.click(screen.getByRole('button', { name: 'Load mailboxes again' }));
    expect(await screen.findByLabelText('sales@shop.example')).toBeChecked();
  });

  it('Create waits for the mailboxes, so a fast click cannot make an unlinked team', () => {
    svc.listMailboxes.mockReturnValue(new Promise(() => undefined));
    renderBuilder();
    type('Team name', 'Repairs');
    expect(create()).toBeInactive();
    expect(why()).toBe('The mailboxes are loading.');
  });

  it('a workspace with no mailbox can still make a team', async () => {
    svc.listMailboxes.mockResolvedValue([]);
    renderBuilder();
    expect(await screen.findByText(/This workspace has no mailbox yet/)).toBeTruthy();
    type('Team name', 'Repairs');
    expect(create()).not.toBeInactive();
  });

  it('says the AI is off only when the workspace has none', async () => {
    ai.getProviders.mockResolvedValue({ success: true, data: { enabled: [], available: [] } });
    renderBuilder();
    expect(await screen.findByText(/^AI team choice is off, so this team gets only/)).toBeTruthy();
  });

  it('CONTROL: with AI there is no such line', async () => {
    renderBuilder();
    await screen.findByLabelText('sales@shop.example');
    await waitFor(() => expect(ai.getProviders).toHaveBeenCalled());
    expect(screen.queryByText(/AI team choice is off/)).toBeNull();
  });

  it('a try sends the fields as they are, saves nothing, and Create works during it', async () => {
    svc.tryEmail.mockReturnValue(new Promise(() => undefined));
    create201();
    renderBuilder();
    await blankNamed('Repairs');
    fireEvent.click(screen.getByRole('button', { name: /^Try an email/ }));
    type('Subject', 'Broken');
    type('Email text', 'My drill broke');
    fireEvent.click(screen.getByRole('button', { name: 'Try this email' }));
    expect(svc.tryEmail).toHaveBeenCalledWith({
      messageSourceId: 11,
      subject: 'Broken',
      text: 'My drill broke',
      draft: { name: 'Repairs', description: 'Repairs and warranty claims', exampleMessages: [] },
    });
    expect(dept.create).not.toHaveBeenCalled();
    fireEvent.click(create());
    await screen.findByTestId('new-team-done');
  });
});
