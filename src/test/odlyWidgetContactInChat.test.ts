import { readFileSync } from 'fs';
import path from 'path';
import { runInThisContext } from 'vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The embeddable widget (public/widget/odly-widget.js) runs here in jsdom with a stubbed fetch.
// These tests pin "Connect with our team" when the server runs the contact steps in the chat
// (config contactInChat): no code box, no form, the visitor types each answer.
// All data is invented.

const WIDGET_SOURCE = readFileSync(
  path.resolve(__dirname, '../../public/widget/odly-widget.js'),
  'utf8'
);
const WIDGET_KEY = 'wk-in-chat';
const API_URL = 'https://api.example.test';
const BASE = `${API_URL}/api/public/chat/${WIDGET_KEY}`;

interface FakeResponse {
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
}
interface FetchCall {
  url: string;
  body: Record<string, unknown> | null;
}

function reply(body: unknown, status = 200): FakeResponse {
  return { ok: status >= 200 && status < 300, status, json: () => Promise.resolve(body) };
}

let calls: FetchCall[] = [];
let chatResponder: (call: FetchCall) => FakeResponse | Promise<FakeResponse>;
let contactResponder: (call: FetchCall) => FakeResponse;
let verificationResponder: (call: FetchCall) => FakeResponse;
let messagesResponder: (call: FetchCall) => FakeResponse;
let escalateResponder: (call: FetchCall) => FakeResponse;
const addedListeners: Array<[string, EventListenerOrEventListenerObject]> = [];
const originalAddListener = document.addEventListener.bind(document);

function callsTo(suffix: string): FetchCall[] {
  return calls.filter((call) => call.url === `${BASE}${suffix}`);
}

function bootWidget(config: Record<string, unknown> = {}): void {
  (window as unknown as { OdlyChatWidget: unknown }).OdlyChatWidget = {
    widgetKey: WIDGET_KEY,
    apiUrl: API_URL,
  };
  const widgetConfig = { name: 'Example Shop', welcomeMessage: 'Hi!', ...config };
  window.fetch = ((url: string, init?: { body?: string }) => {
    const call: FetchCall = {
      url,
      body: init?.body ? (JSON.parse(init.body) as Record<string, unknown>) : null,
    };
    calls.push(call);
    if (url.endsWith('/config'))
      return Promise.resolve(reply({ success: true, config: widgetConfig }));
    if (url === `${BASE}/contact`) return Promise.resolve(contactResponder(call));
    if (url === `${BASE}/escalate`) return Promise.resolve(escalateResponder(call));
    if (url.includes('/email-verification/')) return Promise.resolve(verificationResponder(call));
    if (url.endsWith('/messages')) return Promise.resolve(messagesResponder(call));
    return Promise.resolve(chatResponder(call));
  }) as unknown as typeof fetch;
  runInThisContext(WIDGET_SOURCE);
}

async function flush(ms = 0): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
}

async function openChat(): Promise<void> {
  (document.getElementById('odly-toggle') as HTMLButtonElement).click();
  await flush();
}

async function sendText(text: string): Promise<void> {
  await flush(); // the widget binds the input handlers in a zero-delay timer
  const input = document.getElementById('odly-input') as HTMLTextAreaElement;
  input.value = text;
  (document.getElementById('odly-send') as HTMLButtonElement).click();
  // Enter in the box is the other way to send.
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  await flush();
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  calls = [];
  localStorage.clear();
  chatResponder = () => reply({ success: true, reply: 'Hello there', sessionKey: 'sess-1' });
  contactResponder = () =>
    reply({ hasEmail: true, hasName: true, emailVerified: false, escalated: false });
  verificationResponder = () => reply({ status: 'sent', maskedEmail: 'a***@example.test' });
  messagesResponder = () => reply({ success: true, messages: [] });
  escalateResponder = () =>
    reply({ success: true, conversationId: 9, hasEmail: true, emailVerified: false });
  document.addEventListener = ((
    type: string,
    listener: EventListenerOrEventListenerObject,
    opts?: unknown
  ) => {
    addedListeners.push([type, listener]);
    originalAddListener(type, listener, opts as AddEventListenerOptions);
  }) as typeof document.addEventListener;
});

afterEach(() => {
  addedListeners
    .splice(0)
    .forEach(([type, listener]) => document.removeEventListener(type, listener));
  document.addEventListener = originalAddListener;
  document.getElementById('odly-widget-root')?.remove();
  document.head.querySelectorAll('style').forEach((node) => node.remove());
  vi.useRealTimers();
});

function clickConnect(): void {
  const button = Array.from(document.querySelectorAll('.odly-actions .odly-action-btn')).find(
    (el) => el.textContent === 'Connect with our team'
  ) as HTMLButtonElement | undefined;
  if (!button) throw new Error('no Connect button');
  button.click();
}

describe('odly widget: contact steps in the chat (contactInChat)', () => {
  const unconfirmed = (call: FetchCall) =>
    call.body?.wantsHuman
      ? reply({
          success: true,
          reply: 'We sent a 6-digit code to a***@example.test. Please type it here.',
          sessionKey: 'sess-1',
          escalated: false,
          hasEmail: true,
          emailVerified: false,
          askContact: null,
        })
      : reply({
          success: true,
          reply: 'Answer',
          sessionKey: 'sess-1',
          hasEmail: true,
          emailVerified: false,
        });

  it('Connect with an unconfirmed address ⇒ the server runs the step in the chat: no code box, no /escalate, typing stays open', async () => {
    chatResponder = unconfirmed;
    bootWidget({ emailVerification: { available: true }, contactInChat: true });
    await flush();
    await openChat();
    await sendText('Question one');
    clickConnect();
    await flush();
    expect(calls.filter((call) => call.url === BASE && call.body?.wantsHuman)).toHaveLength(1);
    expect(document.querySelector('.odly-verify')).toBeNull();
    expect(callsTo('/escalate')).toHaveLength(0);
    expect(calls.filter((call) => call.url.includes('/email-verification/'))).toHaveLength(0);
    expect(document.body.textContent).toContain('Please type it here.');
    expect(document.getElementById('odly-input')?.hasAttribute('disabled')).toBe(false);
    await sendText('123456');
    expect(
      calls.filter((call) => call.url === BASE && call.body?.message === '123456')
    ).toHaveLength(1);
  });

  it('CONTROL: without contactInChat, Connect with an unconfirmed address opens the code box', async () => {
    chatResponder = unconfirmed;
    bootWidget({ emailVerification: { available: true } });
    await flush();
    await openChat();
    await sendText('Question one');
    clickConnect();
    await flush();
    expect(document.querySelector('.odly-verify')).not.toBeNull();
    expect(calls.filter((call) => call.url === BASE && call.body?.wantsHuman)).toHaveLength(0);
  });
});
