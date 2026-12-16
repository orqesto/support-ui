/**
 * A website chat with no email account (owner 2026-12-06), through MessageDetail as the app calls
 * the services: the reply box offers the accounts the agent may send from (GET reply-from's
 * `chatAccount`), preset to the chat widget's; Send waits for a choice; the reply names the chosen
 * account (`messageSourceId`), which the backend saves on the chat.
 */
import { baseMessage, renderDetail, svc, event } from '../../__tests__/md4.mobile.utils';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { MessageDetail } from '../../MessageDetail';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { chooseOption } from '@/test/chooseOption';
import { chosenChatAccount } from '../replyFrom';
import {
  CHAT_ACCOUNTS_LOADING_NOTICE,
  CHAT_CHOOSE_ACCOUNT_NOTICE,
  CHAT_NO_EMAIL_ACCOUNT_NOTICE,
  CHAT_NO_SENDABLE_ACCOUNT_NOTICE,
  VISITOR_NO_EMAIL_NOTICE,
} from '@/lib/visitorEmail';
import type { Message } from '@/types';

const SUPPORT = { id: 3, name: 'Support', address: 'support@shop.example' };
const SALES = { id: 4, name: 'Sales', address: 'sales@shop.example' };
const noAccountChat = {
  channel: 'chat',
  sender: 'ada@example.com',
  messageSourceId: null,
} as Partial<Message>;

type Call = unknown[];
const accountOf = (call: Call | undefined) => call?.[13];
const keyOf = (call: Call | undefined) => call?.[5];
const type = (text: string) =>
  fireEvent.change(screen.getByTestId('rich-text-editor'), { target: { value: text } });
const sendButton = () => screen.getByRole('button', { name: /^SEND/ });
const isOff = (el: HTMLElement) => el.getAttribute('aria-disabled') === 'true';
const picker = () => screen.queryByRole('combobox', { name: 'Email account' });
const shown = () => picker()?.closest('[class*="control"]')?.textContent ?? null;

const withChoice = (sources: (typeof SUPPORT)[], suggestedSourceId: number | null) => {
  svc.message.getReplyFrom = vi.fn().mockResolvedValue({
    options: [],
    defaultFrom: null,
    chatAccount: { sources, suggestedSourceId },
  });
};
const ready = async () => {
  await waitFor(() => expect(svc.message.getThreadMessages).toHaveBeenCalled());
  await waitFor(() => expect(svc.message.getReplyFrom).toHaveBeenCalled());
  type('<p>Yes, we ship there.</p>');
};

beforeEach(() => {
  window.localStorage.clear();
  svc.message.getThreadMessages = vi.fn().mockResolvedValue({ data: [event({ id: 900 })] });
  svc.message.reply = vi.fn().mockResolvedValue({ success: true });
  svc.message.replyWithAttachments = vi.fn().mockResolvedValue({ success: true });
});

describe('a website chat with no email account, when accounts are offered', () => {
  it("preset to the widget's account: no notice, Send on, the reply names it", async () => {
    withChoice([SUPPORT, SALES], SALES.id);
    renderDetail(noAccountChat);
    await ready();
    await waitFor(() => expect(picker()).not.toBeNull());
    expect(shown()).toContain('Sales (sales@shop.example)');
    expect(screen.queryByText(CHAT_NO_EMAIL_ACCOUNT_NOTICE)).toBeNull();
    expect(screen.queryByText(CHAT_CHOOSE_ACCOUNT_NOTICE)).toBeNull();
    expect(isOff(sendButton())).toBe(false);
    fireEvent.click(sendButton());
    await waitFor(() => expect(svc.message.reply).toHaveBeenCalledTimes(1));
    expect(accountOf(svc.message.reply.mock.calls[0])).toBe(SALES.id);
  });

  it('no preset: the reply box asks for one and Send is off until the agent picks', async () => {
    withChoice([SUPPORT, SALES], null);
    renderDetail(noAccountChat);
    await ready();
    await screen.findByText(CHAT_CHOOSE_ACCOUNT_NOTICE);
    expect(isOff(sendButton())).toBe(true);
    fireEvent.click(sendButton());
    expect(svc.message.reply).not.toHaveBeenCalled();

    await chooseOption(picker()!, /^Support/);
    await waitFor(() => expect(isOff(sendButton())).toBe(false));
    expect(screen.queryByText(CHAT_CHOOSE_ACCOUNT_NOTICE)).toBeNull();
    fireEvent.click(sendButton());
    await waitFor(() => expect(svc.message.reply).toHaveBeenCalledTimes(1));
    expect(accountOf(svc.message.reply.mock.calls[0])).toBe(SUPPORT.id);
  });

  it('the pick wins over the preset, on the attachments path too', async () => {
    withChoice([SUPPORT, SALES], SALES.id);
    renderDetail(noAccountChat);
    await ready();
    await waitFor(() => expect(picker()).not.toBeNull());
    await chooseOption(picker()!, /^Support/);
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, {
      target: { files: [new File(['x'], 'a.txt', { type: 'text/plain' })] },
    });
    fireEvent.click(sendButton());
    await waitFor(() => expect(svc.message.replyWithAttachments).toHaveBeenCalledTimes(1));
    expect(accountOf(svc.message.replyWithAttachments.mock.calls[0])).toBe(SUPPORT.id);
  });

  it('a reply that waits for its thread names the account chosen when Send was pressed', async () => {
    withChoice([SUPPORT, SALES], SALES.id);
    let release: (value: unknown) => void = () => {};
    svc.message.getThreadMessages = vi.fn(() => new Promise((resolve) => (release = resolve)));
    const view = renderDetail(noAccountChat);
    await waitFor(() => expect(svc.message.getReplyFrom).toHaveBeenCalled());
    type('<p>Yes, we ship there.</p>');
    await waitFor(() => expect(picker()).not.toBeNull());
    fireEvent.click(sendButton());
    // Meanwhile a colleague's first reply gave the chat its account: the record is read again.
    view.rerender(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <MessageDetail
            message={{ ...baseMessage, ...noAccountChat, messageSourceId: 12 } as Message}
            onClose={view.onClose}
          />
        </MemoryRouter>
      </QueryClientProvider>
    );
    release({ data: [event({ id: 900 })] });
    await waitFor(() => expect(svc.message.reply).toHaveBeenCalledTimes(1));
    // The chosen account goes with it: the backend then refuses (409) rather than sending from
    // the colleague's account behind the agent's back.
    expect(accountOf(svc.message.reply.mock.calls[0])).toBe(SALES.id);
  });

  it('no account the agent may send from: it says so, Send is off, no picker', async () => {
    withChoice([], null);
    renderDetail(noAccountChat);
    await ready();
    await screen.findByText(CHAT_NO_SENDABLE_ACCOUNT_NOTICE);
    expect(picker()).toBeNull();
    expect(isOff(sendButton())).toBe(true);
  });

  it('the visitor left no email: their notice, no picker (no account would reach them)', async () => {
    withChoice([SUPPORT], SUPPORT.id);
    renderDetail({ ...noAccountChat, sender: 'anonymous@chat-widget.local' });
    await ready();
    await screen.findByText(VISITOR_NO_EMAIL_NOTICE);
    expect(picker()).toBeNull();
    expect(isOff(sendButton())).toBe(true);
  });

  it('while the account list loads, Send is off and says why (a tooltip, no banner)', async () => {
    svc.message.getReplyFrom = vi.fn(() => new Promise(() => {}));
    renderDetail(noAccountChat);
    await ready();
    expect(isOff(sendButton())).toBe(true);
    // `info`: no banner above the box; the reason is Send's tooltip.
    expect(screen.queryByText(CHAT_ACCOUNTS_LOADING_NOTICE)).toBeNull();
    expect(screen.queryByText(CHAT_NO_EMAIL_ACCOUNT_NOTICE)).toBeNull();
    expect(screen.queryByText(CHAT_CHOOSE_ACCOUNT_NOTICE)).toBeNull();
    fireEvent.focus(sendButton());
    expect(await screen.findByRole('tooltip')).toHaveTextContent(CHAT_ACCOUNTS_LOADING_NOTICE);
    // Nothing goes out either way: the reply would have no account and the backend would refuse it.
    fireEvent.click(sendButton());
    fireEvent.keyDown(screen.getByTestId('rich-text-editor'), { key: 'Enter', ctrlKey: true });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(svc.message.reply).not.toHaveBeenCalled();
    expect(svc.message.replyWithAttachments).not.toHaveBeenCalled();
  });

  it('a failed send retried from the same account keeps its key; another account gets a new one', async () => {
    withChoice([SUPPORT, SALES], SALES.id);
    svc.message.reply = vi
      .fn()
      .mockRejectedValueOnce(new Error('Network Error'))
      .mockRejectedValueOnce(new Error('Network Error'))
      .mockResolvedValue({ success: true });
    renderDetail(noAccountChat);
    await ready();
    await waitFor(() => expect(picker()).not.toBeNull());
    fireEvent.click(sendButton());
    await waitFor(() => expect(svc.message.reply).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(isOff(sendButton())).toBe(false));
    // Control: the same email again is a retry, so the backend can dedup it.
    fireEvent.click(sendButton());
    await waitFor(() => expect(svc.message.reply).toHaveBeenCalledTimes(2));
    const calls = svc.message.reply.mock.calls;
    expect(keyOf(calls[1])).toBe(keyOf(calls[0]));
    await waitFor(() => expect(isOff(sendButton())).toBe(false));
    // From another account it is another email: an old key would be answered with the old send.
    await chooseOption(picker()!, /^Support/);
    fireEvent.click(sendButton());
    await waitFor(() => expect(svc.message.reply).toHaveBeenCalledTimes(3));
    expect(accountOf(calls[2])).toBe(SUPPORT.id);
    expect(keyOf(calls[2])).toEqual(expect.any(String));
    expect(keyOf(calls[2])).not.toBe(keyOf(calls[0]));
  });
});

describe('chosenChatAccount', () => {
  const choice = { sources: [SUPPORT, SALES], suggestedSourceId: SALES.id };
  it('a pick that is still offered wins over the preset', () => {
    expect(chosenChatAccount(choice, SUPPORT.id)).toBe(SUPPORT.id);
  });
  it('a pick no longer offered (the list was read again) falls back to the preset', () => {
    expect(chosenChatAccount(choice, 99)).toBe(SALES.id);
    expect(chosenChatAccount({ sources: [SUPPORT], suggestedSourceId: null }, 99)).toBeUndefined();
  });
  it('no choice from the backend: none', () => {
    expect(chosenChatAccount(null, SUPPORT.id)).toBeUndefined();
  });
});

describe('CONTROLS', () => {
  it('a backend that offers no choice: the account notice, as before', async () => {
    svc.message.getReplyFrom = vi.fn().mockResolvedValue({ options: [], defaultFrom: null });
    renderDetail(noAccountChat);
    await ready();
    await screen.findByText(CHAT_NO_EMAIL_ACCOUNT_NOTICE);
    expect(picker()).toBeNull();
    expect(isOff(sendButton())).toBe(true);
  });

  it('a chat that has its account: not asked, no picker, the reply names no account', async () => {
    withChoice([SUPPORT], SUPPORT.id);
    renderDetail({ ...noAccountChat, messageSourceId: 12 });
    await waitFor(() => expect(svc.message.getThreadMessages).toHaveBeenCalled());
    type('<p>Hello</p>');
    expect(svc.message.getReplyFrom).not.toHaveBeenCalled();
    expect(picker()).toBeNull();
    fireEvent.click(sendButton());
    await waitFor(() => expect(svc.message.reply).toHaveBeenCalledTimes(1));
    expect(accountOf(svc.message.reply.mock.calls[0])).toBeUndefined();
  });

  it('an email thread: a chatAccount in the answer is ignored', async () => {
    withChoice([SUPPORT], SUPPORT.id);
    renderDetail({ channel: 'email', sender: 'ada@example.com', messageSourceId: 12 });
    await ready();
    expect(picker()).toBeNull();
    fireEvent.click(sendButton());
    await waitFor(() => expect(svc.message.reply).toHaveBeenCalledTimes(1));
    expect(accountOf(svc.message.reply.mock.calls[0])).toBeUndefined();
  });
});
