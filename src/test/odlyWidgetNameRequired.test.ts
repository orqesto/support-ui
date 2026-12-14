import { readFileSync } from 'fs';
import path from 'path';
import { runInThisContext } from 'vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The embeddable widget (public/widget/odly-widget.js) runs here in jsdom with a stubbed fetch.
// These tests pin the name the backend requires (contactFields.name) when the widget collects visitor details.
// All data is invented.

const WIDGET_SOURCE = readFileSync(
  path.resolve(__dirname, '../../public/widget/odly-widget.js'),
  'utf8'
);
const WIDGET_KEY = 'wk-name';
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

function contactBox(): HTMLElement | null {
  return document.querySelector('.odly-contact');
}

function fillAndSubmit(name: string, email: string): void {
  (document.querySelector('.odly-contact-name') as HTMLInputElement).value = name;
  (document.querySelector('.odly-contact-email') as HTMLInputElement).value = email;
  (document.querySelector('.odly-contact-submit') as HTMLButtonElement).click();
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

/** The "Connect with our team" quick action. */
function clickConnect(): void {
  const button = Array.from(document.querySelectorAll('.odly-actions .odly-action-btn')).find(
    (el) => el.textContent === 'Connect with our team'
  ) as HTMLButtonElement | undefined;
  if (!button) throw new Error('no Connect button');
  button.click();
}

function handedOff(): boolean {
  return localStorage.getItem(`odly_handoff_${WIDGET_KEY}`) !== null;
}

describe('odly widget: the name required (contactFields.name, BE collectUserInfo on)', () => {
  const askName = () =>
    reply({
      success: true,
      reply: 'Please tell us your name.',
      sessionKey: 'sess-1',
      askContact: 'required',
      contactFields: { name: 'required' },
    });
  const nameInput = () => document.querySelector('.odly-contact-name') as HTMLInputElement;
  const errorLine = () => document.querySelector('.odly-contact-error')?.textContent ?? '';

  it('the form marks the name required and blocks a submit without it, no /contact call', async () => {
    chatResponder = askName;
    bootWidget();
    await flush();
    await openChat();
    await sendText('ann@example.test');
    expect(contactBox()).not.toBeNull();
    expect(nameInput().required).toBe(true);
    expect(nameInput().placeholder.endsWith(' *')).toBe(true);
    fillAndSubmit('', 'ann@example.test');
    await flush();
    expect(callsTo('/contact')).toHaveLength(0);
    expect(errorLine()).toBe('Please enter your name.');
  });

  it('with the name: posts name and email to /contact', async () => {
    chatResponder = askName;
    bootWidget();
    await flush();
    await openChat();
    await sendText('ann@example.test');
    fillAndSubmit('Ann Example', 'ann@example.test');
    await flush();
    expect(callsTo('/contact')).toHaveLength(1);
    expect(callsTo('/contact')[0].body).toEqual({
      sessionKey: 'sess-1',
      name: 'Ann Example',
      email: 'ann@example.test',
    });
  });

  it('CONTROL: no contactFields ⇒ the name stays optional, a submit without it posts', async () => {
    chatResponder = () =>
      reply({ success: true, reply: 'Answer', sessionKey: 'sess-1', askContact: 'required' });
    bootWidget();
    await flush();
    await openChat();
    await sendText('Question one');
    expect(nameInput().required).toBe(false);
    fillAndSubmit('', 'ann@example.test');
    await flush();
    expect(callsTo('/contact')).toHaveLength(1);
  });

  it('/contact answers 400 name_required ⇒ the name text, not the invalid-email text', async () => {
    chatResponder = () =>
      reply({ success: true, reply: 'Answer', sessionKey: 'sess-1', askContact: 'required' });
    contactResponder = () => reply({ success: false, code: 'name_required' }, 400);
    bootWidget();
    await flush();
    await openChat();
    await sendText('Question one');
    fillAndSubmit('', 'ann@example.test');
    await flush();
    expect(errorLine()).toBe('Please enter your name.');
  });

  it('CONTROL: /contact answers 400 with no code ⇒ the invalid-email text', async () => {
    chatResponder = () =>
      reply({ success: true, reply: 'Answer', sessionKey: 'sess-1', askContact: 'required' });
    contactResponder = () => reply({ success: false }, 400);
    bootWidget();
    await flush();
    await openChat();
    await sendText('Question one');
    fillAndSubmit('', 'not-an-address');
    await flush();
    expect(errorLine()).toBe('Please enter a valid email address.');
  });

  it('"Change email" after the server holds the hand-over keeps the name required', async () => {
    chatResponder = askName;
    escalateResponder = () =>
      reply(
        { success: false, verificationRequired: true, hasEmail: true, emailVerified: false },
        409
      );
    const verifyButton = (label: string) =>
      Array.from(document.querySelectorAll('.odly-verify .odly-action-btn')).find(
        (el) => el.textContent === label
      ) as HTMLButtonElement | undefined;
    bootWidget({ emailVerification: { available: true } });
    await flush();
    await openChat();
    await sendText('ann@example.test');
    fillAndSubmit('Ann Example', 'ann@example.test');
    await flush();
    verifyButton('Skip')?.click();
    await flush();
    clickConnect();
    await flush();
    verifyButton('Send code')?.click();
    await flush();
    verifyButton('Change email')?.click();
    await flush();
    expect(contactBox()).not.toBeNull();
    expect(nameInput().required).toBe(true);
  });

  it('/escalate answers 409 name_required ⇒ the form opens with the name required, not handed off', async () => {
    // An email on file: "Connect with our team" goes straight to /escalate.
    chatResponder = () =>
      reply({ success: true, reply: 'Answer', sessionKey: 'sess-1', hasEmail: true });
    escalateResponder = () =>
      reply(
        {
          success: false,
          code: 'name_required',
          error: 'Please tell us your name first.',
          askContact: 'required',
          contactFields: { name: 'required' },
        },
        409
      );
    bootWidget();
    await flush();
    await openChat();
    await sendText('Question one');
    clickConnect();
    await flush();
    expect(callsTo('/escalate')).toHaveLength(1);
    expect(handedOff()).toBe(false);
    expect(contactBox()).not.toBeNull();
    expect(nameInput().required).toBe(true);
    expect(document.body.textContent).toContain('Please tell us your name first.');
  });
});
