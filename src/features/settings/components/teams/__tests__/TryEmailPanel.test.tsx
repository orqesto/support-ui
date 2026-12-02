import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError } from '@/test/apiError';
import { listOptions } from '@/test/chooseOption';
import type * as BuilderService from '../../../services/teamBuilder.service';

const svc = vi.hoisted(() => ({ tryEmail: vi.fn() }));
vi.mock('../../../services/teamBuilder.service', async (orig) => ({
  ...(await orig<typeof BuilderService>()),
  teamBuilderService: svc,
}));
const { TryEmailPanel } = await import('../TryEmailPanel');

const MAILBOXES = [
  { id: 1, label: 'sales@shop.example', enabled: true, activeTeams: 2 },
  { id: 2, label: 'old@shop.example', enabled: false, activeTeams: 2 },
];
const DRAFT = { name: 'Repairs', description: 'Repairs', exampleMessages: [] };
const ANSWER = {
  team: { id: null, name: 'Repairs', isDraft: true },
  sure: true,
  decidedBy: 'ai',
  aiState: 'used',
  aiAtSaveOn: true,
  draftOffered: true,
};
const panel = (props = {}) => (
  <TryEmailPanel draft={DRAFT} mailboxes={MAILBOXES} ticked={[1]} {...props} />
);
const tryButton = () => screen.getByRole('button', { name: 'Try this email' });
const fill = (text = 'My drill broke') =>
  fireEvent.change(screen.getByLabelText('Email text'), { target: { value: text } });
const open = (props = {}) => {
  const view = render(panel(props));
  fireEvent.click(screen.getByRole('button', { name: /^Try an email/ }));
  return view;
};
const tryWith = (answer: object) => {
  svc.tryEmail.mockResolvedValue({ ...ANSWER, ...answer });
  open();
  fill();
  fireEvent.click(tryButton());
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('TryEmailPanel', () => {
  it.each([
    [{}, 'Would go to Repairs. Pretty sure.'],
    [{ sure: false }, 'Would probably go to Repairs, but it is not a clear match.'],
    [{ team: null, sure: false, decidedBy: 'none' }, 'Not sure: it would wait in Needs Routing.'],
    [{ decidedBy: 'rules', aiState: 'not_needed' }, 'Decided without AI.'],
    [{ team: null, sure: false, decidedBy: 'none' }, 'The AI was asked and did not choose a team.'],
    [{ aiState: 'off' }, 'AI is off for this workspace, so it was not asked.'],
    [{ aiState: 'limit' }, "The workspace's AI limit is reached, so the AI was not asked."],
    [{ aiState: 'failed' }, 'The AI did not answer this time. Try again in a moment.'],
    [{ draftOffered: false }, 'This mailbox has too many teams for the AI to consider a new one.'],
    [
      { aiAtSaveOn: false, aiState: 'failed' },
      'AI team choice for new email is off in this workspace, so real mail may be routed differently.',
    ],
    [
      { aiAtSaveOn: false },
      'AI team choice for new email is off in this workspace, so real mail may be routed differently.',
    ],
  ])('answer %j says "%s"', async (answer, sentence) => {
    tryWith(answer);
    expect(await screen.findByText(sentence)).toBeTruthy();
  });

  it('a plain AI answer says one sentence only', async () => {
    tryWith({});
    const answer = (await screen.findByText(/Pretty sure/)).parentElement;
    expect(answer?.textContent).toBe('Would go to Repairs. Pretty sure.');
  });

  it('does not mention the at-save switch when the AI was not needed', async () => {
    tryWith({ decidedBy: 'rules', aiState: 'not_needed', aiAtSaveOn: false });
    await screen.findByText('Decided without AI.');
    expect(screen.queryByText(/AI team choice for new email/)).toBeNull();
  });

  it('stops the request when the page is left', () => {
    svc.tryEmail.mockReturnValue(new Promise(() => undefined));
    const { unmount } = open();
    fill();
    fireEvent.click(tryButton());
    const signal = svc.tryEmail.mock.calls[0][1] as AbortSignal;
    expect(signal.aborted).toBe(false);
    unmount();
    expect(signal.aborted).toBe(true);
  });

  it.each([
    ['loading', 'The mailboxes are loading.'],
    ['failed', 'The mailboxes could not be loaded.'],
    ['ready', 'There is no mailbox to try with.'],
  ])('no mailboxes, %s: says "%s"', (mailboxState, sentence) => {
    open({ mailboxes: [], ticked: [], mailboxState });
    expect(tryButton()).toHaveAccessibleDescription(sentence);
  });

  it('counts the subject and the text, and says when they were cut', () => {
    open();
    const subject = screen.getByLabelText('Subject');
    fireEvent.change(subject, { target: { value: 'a'.repeat(301) } });
    expect(subject).toHaveValue('a'.repeat(300));
    expect(screen.getByText('It was cut to 300 characters.')).toBeTruthy();
    expect(screen.getByText('300 of 300 characters')).toBeTruthy();
    fireEvent.change(subject, { target: { value: 'short' } });
    expect(screen.queryByText(/It was cut/)).toBeNull();
    fill('b'.repeat(10_001));
    expect(screen.getByLabelText('Email text')).toHaveValue('b'.repeat(10_000));
    expect(screen.getByText('It was cut to 10000 characters.')).toBeTruthy();
  });

  it('two clicks send one try', async () => {
    svc.tryEmail.mockResolvedValue(ANSWER);
    open();
    fill();
    const button = tryButton();
    await act(() => {
      button.click();
      button.click();
      return Promise.resolve();
    });
    await screen.findByText(/Pretty sure/);
    expect(svc.tryEmail).toHaveBeenCalledTimes(1);
  });

  it('says what is missing before the click', () => {
    const { rerender } = open({ draft: { ...DRAFT, name: ' ' } });
    expect(tryButton()).toHaveAccessibleDescription('Enter a team name first.');
    rerender(panel());
    expect(tryButton()).toHaveAccessibleDescription('Paste the text of an email first.');
    rerender(panel({ mailboxes: [], ticked: [] }));
    expect(tryButton()).toHaveAccessibleDescription('There is no mailbox to try with.');
    fireEvent.click(tryButton());
    expect(svc.tryEmail).not.toHaveBeenCalled();
  });

  it('offers the ticked mailboxes; with none ticked, all of them, and says so', async () => {
    const { rerender } = open();
    const select = () => screen.getByRole('combobox', { name: 'Mailbox the email comes to' });
    expect(await listOptions(select())).toEqual(['sales@shop.example']);
    rerender(panel({ ticked: [] }));
    expect(screen.getByText(/No mailbox is ticked/)).toBeTruthy();
    expect(screen.getAllByRole('option').map((one) => one.textContent)).toEqual([
      'sales@shop.example',
      'old@shop.example (switched off)',
    ]);
  });

  it('an answer for older fields is not shown as the answer', async () => {
    let finish: (value: unknown) => void = () => undefined;
    svc.tryEmail.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const { rerender } = open();
    fill();
    fireEvent.click(tryButton());
    rerender(panel({ draft: { ...DRAFT, description: 'Something else' } }));
    await act(() => {
      finish(ANSWER);
      return Promise.resolve();
    });
    expect(await screen.findByText(/You changed something after this try/)).toBeTruthy();
    expect(screen.queryByText(/Pretty sure/)).toBeNull();
    // CONTROL: back to the fields it was asked with, it is the answer.
    rerender(panel());
    expect(screen.getByText(/Pretty sure/)).toBeTruthy();
  });

  it('the limit and a server failure each say one sentence; a new try works', async () => {
    svc.tryEmail.mockRejectedValueOnce(
      await apiError(429, { error: 'Too many', code: 'RATE_LIMITED', retryAfter: 240 })
    );
    svc.tryEmail.mockRejectedValueOnce(await apiError(500));
    svc.tryEmail.mockResolvedValueOnce(ANSWER);
    open();
    fill();
    fireEvent.click(tryButton());
    expect(
      await screen.findByText('Too many requests right now. Try again in 4 minutes.')
    ).toBeTruthy();
    fireEvent.click(tryButton());
    expect(await screen.findByText(/The try did not work. Nothing was saved/)).toBeTruthy();
    await waitFor(() => expect(tryButton()).not.toBeInactive());
    fireEvent.click(tryButton());
    expect(await screen.findByText(/Pretty sure/)).toBeTruthy();
  });
});
