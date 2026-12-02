/**
 * The reply composer's From picker (reply from alias, 2026-12-02), through MessageDetail as the app
 * calls the services: what the picker shows, and the `fromAddress` each way of sending carries.
 */
import { renderDetail, svc, event } from '../../__tests__/md4.mobile.utils';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { chooseOption } from '@/test/chooseOption';

const MAIN = 'support@shop.example';
const ALIAS = 'sales@shop.example';
const type = (text: string) =>
  fireEvent.change(screen.getByTestId('rich-text-editor'), { target: { value: text } });
const pressSend = () => fireEvent.click(screen.getByRole('button', { name: /^SEND$/ }));
const picker = () => screen.queryByRole('combobox', { name: 'From' });
const shownFrom = () => {
  const control = picker();
  return control?.closest('[class*="control"]')?.textContent ?? null;
};

type Call = unknown[];
const fromOf = (call: Call | undefined) => call?.[12];
const keyOf = (call: Call | undefined) => call?.[5];
const guardOf = (call: Call | undefined) => call?.[10] as { resendOfEventId?: number } | undefined;
const calls = () => svc.message.reply.mock.calls as Call[];

const withFrom = (options: string[], defaultFrom: string | null) => {
  svc.message.getReplyFrom = vi.fn().mockResolvedValue({ options, defaultFrom });
};
const timeout = () =>
  Object.assign(new Error('timeout of 30000ms exceeded'), { code: 'ECONNABORTED' });

const undeliveredFromAlias = event({
  id: 942,
  type: 'agent_reply',
  content: 'Your parcel ships today.',
  authorEmail: ALIAS,
  authorId: 7,
  metadata: { delivered: false },
});

beforeEach(() => {
  window.localStorage.clear();
  svc.message.getThreadMessages = vi.fn().mockResolvedValue({ data: [event({ id: 900 })] });
  svc.message.reply = vi.fn().mockResolvedValue({ success: true });
});

const ready = async () => {
  await waitFor(() => expect(svc.message.getThreadMessages).toHaveBeenCalled());
  await screen.findAllByText('Hi there');
};
const readyWithPicker = async () => {
  await ready();
  type('<p>On its way.</p>');
  await waitFor(() => expect(picker()).not.toBeNull());
};

describe('when the picker shows', () => {
  it('two addresses: shown, preset to the default', async () => {
    withFrom([MAIN, ALIAS], ALIAS);
    renderDetail();
    await readyWithPicker();
    expect(shownFrom()).toContain(ALIAS);
    expect(svc.message.getReplyFrom).toHaveBeenCalledWith(expect.any(Number));
  });

  it('one address, or none (chat channel, Compose-started thread, older backend): no picker', async () => {
    withFrom([MAIN], MAIN);
    renderDetail();
    await ready();
    type('<p>On its way.</p>');
    await waitFor(() => expect(svc.message.getReplyFrom).toHaveBeenCalled());
    expect(picker()).toBeNull();
  });

  it('the service answering nothing usable (an older backend) shows no picker', async () => {
    svc.message.getReplyFrom = vi.fn().mockResolvedValue([]);
    renderDetail();
    await ready();
    type('<p>On its way.</p>');
    await waitFor(() => expect(svc.message.getReplyFrom).toHaveBeenCalled());
    expect(picker()).toBeNull();
    pressSend();
    await waitFor(() => expect(svc.message.reply).toHaveBeenCalledTimes(1));
    expect(fromOf(calls()[0])).toBeUndefined();
  });

  it('an internal note has no From', async () => {
    withFrom([MAIN, ALIAS], MAIN);
    renderDetail();
    await readyWithPicker();
    fireEvent.keyDown(document.body, { key: 'n' });
    await screen.findByPlaceholderText(/^Internal note/);
    expect(picker()).toBeNull();
  });
});

describe('what a reply carries', () => {
  it('untouched picker: no fromAddress (the server picks its default)', async () => {
    withFrom([MAIN, ALIAS], ALIAS);
    renderDetail();
    await readyWithPicker();
    pressSend();
    await waitFor(() => expect(svc.message.reply).toHaveBeenCalledTimes(1));
    expect(fromOf(calls()[0])).toBeUndefined();
  });

  it('changed From: the reply carries it', async () => {
    withFrom([MAIN, ALIAS], MAIN);
    renderDetail();
    await readyWithPicker();
    await chooseOption(picker()!, ALIAS);
    expect(shownFrom()).toContain(ALIAS);
    pressSend();
    await waitFor(() => expect(svc.message.reply).toHaveBeenCalledTimes(1));
    expect(fromOf(calls()[0])).toBe(ALIAS);
  });

  it('changing From after a failed send mints a NEW idempotency key (another email)', async () => {
    withFrom([MAIN, ALIAS], MAIN);
    svc.message.reply = vi
      .fn()
      .mockRejectedValueOnce(timeout())
      .mockResolvedValueOnce({ success: true });
    renderDetail();
    await readyWithPicker();
    pressSend();
    await screen.findByRole('alert');
    await chooseOption(picker()!, ALIAS);
    pressSend();
    await waitFor(() => expect(svc.message.reply).toHaveBeenCalledTimes(2));
    const [first, second] = calls();
    expect(fromOf(second)).toBe(ALIAS);
    expect(typeof keyOf(second)).toBe('string');
    expect(keyOf(second)).not.toBe(keyOf(first));
  });

  it('a refused From (400 FROM_NOT_ALLOWED) says so instead of a generic failure', async () => {
    withFrom([MAIN, ALIAS], MAIN);
    svc.message.reply = vi.fn().mockRejectedValueOnce(
      Object.assign(new Error('fromAddress is not allowed'), {
        status: 400,
        data: { success: false, error: 'fromAddress is not allowed', code: 'FROM_NOT_ALLOWED' },
      })
    );
    renderDetail();
    await readyWithPicker();
    await chooseOption(picker()!, ALIAS);
    pressSend();
    const bar = within(await screen.findByRole('alert'));
    expect(bar.getByText(/That address can't send from this mailbox — pick another/)).toBeTruthy();
  });
});

describe('more ways a reply goes', () => {
  it('with files (multipart): a changed From rides on replyWithAttachments', async () => {
    withFrom([MAIN, ALIAS], MAIN);
    svc.message.replyWithAttachments = vi.fn().mockResolvedValue({ success: true });
    renderDetail();
    await readyWithPicker();
    await chooseOption(picker()!, ALIAS);
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(['x'], 'label.pdf')] } });
    await screen.findByText('label.pdf');
    pressSend();
    await waitFor(() => expect(svc.message.replyWithAttachments).toHaveBeenCalledTimes(1));
    expect((svc.message.replyWithAttachments.mock.calls[0] as Call)[12]).toBe(ALIAS);
  });

  it('no default from the server: the first address counts as it — picked, nothing is sent', async () => {
    withFrom([MAIN, ALIAS], null);
    renderDetail();
    await readyWithPicker();
    expect(shownFrom()).toContain(MAIN);
    pressSend();
    await waitFor(() => expect(svc.message.reply).toHaveBeenCalledTimes(1));
    expect(fromOf(calls()[0])).toBeUndefined();
  });

  it('…and an explicit pick of the first address back is not sent either', async () => {
    withFrom([MAIN, ALIAS], null);
    renderDetail();
    await readyWithPicker();
    await chooseOption(picker()!, ALIAS);
    await chooseOption(picker()!, MAIN);
    pressSend();
    await waitFor(() => expect(svc.message.reply).toHaveBeenCalledTimes(1));
    expect(fromOf(calls()[0])).toBeUndefined();
  });
});

describe('a reply that waits for its thread', () => {
  it('goes from the From shown when Send was pressed', async () => {
    withFrom([MAIN, ALIAS], MAIN);
    let land: (events: unknown[]) => void = () => undefined;
    svc.message.getThreadMessages = vi.fn().mockImplementation(
      () =>
        new Promise((resolve) => {
          land = (events) => resolve({ data: events });
        })
    );
    renderDetail();
    type('<p>On its way.</p>');
    await waitFor(() => expect(picker()).not.toBeNull());
    await chooseOption(picker()!, ALIAS);
    pressSend();
    expect(svc.message.reply).not.toHaveBeenCalled();
    // Locked while it waits: the pressed From cannot be changed under it.
    expect(picker()?.hasAttribute('disabled')).toBe(true);
    await act(() => Promise.resolve(land([event({ id: 900 })])));
    await waitFor(() => expect(svc.message.reply).toHaveBeenCalledTimes(1));
    expect(fromOf(calls()[0])).toBe(ALIAS);
  });
});

describe('resends', () => {
  it('Resend set after the first render: the picker shows the replaced reply’s From and the resend carries it', async () => {
    withFrom([MAIN, ALIAS], MAIN);
    svc.message.getThreadMessages = vi
      .fn()
      .mockResolvedValue({ data: [event({ id: 900 }), undeliveredFromAlias] });
    renderDetail();
    await ready();
    await screen.findByText('Not delivered');
    await waitFor(() => expect(svc.message.getReplyFrom).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: /^Resend the reply/ }));
    await screen.findByText(/Resending a reply/);
    await waitFor(() => expect(shownFrom()).toContain(ALIAS));
    pressSend();
    await waitFor(() => expect(svc.message.reply).toHaveBeenCalledTimes(1));
    expect(guardOf(calls()[0])?.resendOfEventId).toBe(942);
    expect(fromOf(calls()[0])).toBe(ALIAS);
  });

  it('a pick made before Resend is forgotten: the picker moves to the replaced reply’s From', async () => {
    withFrom([MAIN, ALIAS], MAIN);
    svc.message.getThreadMessages = vi
      .fn()
      .mockResolvedValue({ data: [event({ id: 900 }), undeliveredFromAlias] });
    renderDetail();
    await ready();
    await screen.findByText('Not delivered');
    // The failed reply's own text is still in the composer: Resend takes it over.
    type('<p>Your parcel ships today.</p>');
    await waitFor(() => expect(picker()).not.toBeNull());
    await chooseOption(picker()!, ALIAS);
    await chooseOption(picker()!, MAIN);
    expect(shownFrom()).toContain(MAIN);
    fireEvent.click(screen.getByRole('button', { name: /^Resend the reply/ }));
    await screen.findByText(/Resending a reply/);
    await waitFor(() => expect(shownFrom()).toContain(ALIAS));
  });

  it('a resend on a thread with no options carries no fromAddress', async () => {
    withFrom([], null);
    svc.message.getThreadMessages = vi
      .fn()
      .mockResolvedValue({ data: [event({ id: 900 }), undeliveredFromAlias] });
    renderDetail();
    await ready();
    await screen.findByText('Not delivered');
    fireEvent.click(screen.getByRole('button', { name: /^Resend the reply/ }));
    await screen.findByText(/Resending a reply/);
    pressSend();
    await waitFor(() => expect(svc.message.reply).toHaveBeenCalledTimes(1));
    expect(guardOf(calls()[0])?.resendOfEventId).toBe(942);
    expect(fromOf(calls()[0])).toBeUndefined();
  });

  it('Retry after a failed alias send, picker set back to the default: the retry carries the default', async () => {
    withFrom([MAIN, ALIAS], MAIN);
    svc.message.reply = vi
      .fn()
      .mockRejectedValueOnce(
        Object.assign(new Error('A server error occurred. Please try again later.'), {
          status: 502,
          data: { success: false, error: 'SMTP timed out', eventId: 955, uncertain: false },
        })
      )
      .mockResolvedValue({ success: true });
    renderDetail();
    await readyWithPicker();
    await chooseOption(picker()!, ALIAS);
    pressSend();
    const bar = within(await screen.findByRole('alert'));
    expect(fromOf(calls()[0])).toBe(ALIAS);
    await chooseOption(picker()!, MAIN);
    fireEvent.click(bar.getByRole('button', { name: 'Send again' }));
    await waitFor(() => expect(svc.message.reply).toHaveBeenCalledTimes(2));
    expect(guardOf(calls()[1])?.resendOfEventId).toBe(955);
    expect(fromOf(calls()[1])).toBe(MAIN);
  });

  it('"Send this reply again?" confirmed: the send carries the From the picker shows', async () => {
    withFrom([MAIN, ALIAS], MAIN);
    svc.message.reply = vi
      .fn()
      .mockRejectedValueOnce(
        Object.assign(new Error('A server error occurred. Please try again later.'), {
          status: 502,
          data: { success: false, error: 'SMTP timed out', eventId: 955, uncertain: true },
        })
      )
      .mockResolvedValue({ success: true });
    renderDetail();
    await readyWithPicker();
    pressSend();
    await screen.findByRole('alert');
    expect(fromOf(calls()[0])).toBeUndefined();
    await chooseOption(picker()!, ALIAS);
    pressSend();
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText('Send this reply again?')).toBeTruthy();
    fireEvent.click(dialog.getByRole('button', { name: 'Send again' }));
    await waitFor(() => expect(svc.message.reply).toHaveBeenCalledTimes(2));
    expect(guardOf(calls()[1])?.resendOfEventId).toBe(955);
    expect(fromOf(calls()[1])).toBe(ALIAS);
  });
});
