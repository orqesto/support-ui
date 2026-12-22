import { readFileSync } from 'fs';
import path from 'path';
import { runInThisContext } from 'vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The embeddable widget (public/widget/odly-widget.js) runs here in jsdom with a stubbed fetch.
// These tests pin the optional contact line, the required contact form and the typing dots.
// All data is invented.

const WIDGET_SOURCE = readFileSync(
  path.resolve(__dirname, '../../public/widget/odly-widget.js'),
  'utf8'
);
const WIDGET_KEY = 'wk-contact';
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

describe('odly widget: typing dots', () => {
  it('renders the typing dots right after send, before the answer arrives', async () => {
    let release: (value: FakeResponse) => void = () => undefined;
    chatResponder = () => new Promise<FakeResponse>((resolve) => (release = resolve));
    bootWidget();
    await flush();
    await openChat();
    await sendText('Where is my order?');
    expect(document.querySelectorAll('.odly-typing')).toHaveLength(1);
    release(reply({ success: true, reply: 'On its way' }));
    await flush();
    expect(document.querySelectorAll('.odly-typing')).toHaveLength(0);
  });
});

describe('odly widget: askContact', () => {
  it('optional: shows the line under the answer, dismissable, not shown again after dismiss', async () => {
    chatResponder = () =>
      reply({ success: true, reply: 'Answer', sessionKey: 'sess-1', askContact: 'optional' });
    bootWidget();
    await flush();
    await openChat();
    await sendText('Question one');
    const box = contactBox();
    expect(box).not.toBeNull();
    expect(box?.textContent).toContain('Want the reply by email too?');
    expect(box?.querySelector('.odly-contact-name')).not.toBeNull();
    expect(box?.querySelector('.odly-contact-email')).not.toBeNull();
    expect(document.getElementById('odly-send')?.hasAttribute('disabled')).toBe(false);

    (document.querySelector('.odly-contact-dismiss') as HTMLButtonElement).click();
    expect(contactBox()).toBeNull();

    await sendText('Question two');
    expect(calls.filter((call) => call.url === BASE)).toHaveLength(2);
    expect(contactBox()).toBeNull();
  });

  it('optional: the line goes away when the visitor sends the next message', async () => {
    chatResponder = (call) =>
      call.body?.message === 'one'
        ? reply({ success: true, reply: 'A', sessionKey: 'sess-1', askContact: 'optional' })
        : reply({ success: true, reply: 'B', sessionKey: 'sess-1', askContact: null });
    bootWidget();
    await flush();
    await openChat();
    await sendText('one');
    expect(contactBox()).not.toBeNull();
    await sendText('two');
    expect(contactBox()).toBeNull();
  });

  it('required: shows the form without a dismiss, and sending is blocked until submit', async () => {
    chatResponder = () =>
      reply({ success: true, reply: 'Answer', sessionKey: 'sess-1', askContact: 'required' });
    bootWidget();
    await flush();
    await openChat();
    await sendText('Question one');
    expect(contactBox()).not.toBeNull();
    expect(document.querySelector('.odly-contact-dismiss')).toBeNull();
    expect(document.getElementById('odly-send')?.hasAttribute('disabled')).toBe(true);
    expect(document.getElementById('odly-input')?.hasAttribute('disabled')).toBe(true);

    const before = calls.filter((call) => call.url === BASE).length;
    await sendText('sneaky');
    expect(calls.filter((call) => call.url === BASE)).toHaveLength(before);
  });

  it('submit posts sessionKey, name and email to /contact and hides the form', async () => {
    chatResponder = () =>
      reply({ success: true, reply: 'Answer', sessionKey: 'sess-1', askContact: 'required' });
    bootWidget();
    await flush();
    await openChat();
    await sendText('Question one');
    fillAndSubmit('Ann Example', 'ann@example.test');
    await flush();
    expect(callsTo('/contact')).toHaveLength(1);
    expect(callsTo('/contact')[0].body).toEqual({
      sessionKey: 'sess-1',
      name: 'Ann Example',
      email: 'ann@example.test',
    });
    expect(contactBox()).toBeNull();
    expect(document.getElementById('odly-send')?.hasAttribute('disabled')).toBe(false);
  });

  it('required submit with an unconfirmed address starts the email-code flow', async () => {
    chatResponder = () =>
      reply({ success: true, reply: 'Answer', sessionKey: 'sess-1', askContact: 'required' });
    bootWidget({ emailVerification: { available: true } });
    await flush();
    await openChat();
    await sendText('Question one');
    fillAndSubmit('', 'ann@example.test');
    await flush();
    expect(callsTo('/contact')[0].body).toEqual({
      sessionKey: 'sess-1',
      email: 'ann@example.test',
    });
    expect(callsTo('/email-verification/send')).toHaveLength(1);
    expect(document.querySelector('.odly-verify-input')).not.toBeNull();
  });

  it('a bad address keeps the form open with an error (400)', async () => {
    chatResponder = () =>
      reply({ success: true, reply: 'Answer', sessionKey: 'sess-1', askContact: 'required' });
    contactResponder = () => reply({ success: false, error: 'bad email' }, 400);
    bootWidget();
    await flush();
    await openChat();
    await sendText('Question one');
    fillAndSubmit('', 'not-an-email');
    await flush();
    expect(contactBox()).not.toBeNull();
    expect(document.querySelector('.odly-contact-error')?.textContent).toBeTruthy();
  });

  it('an escalated contact answer runs the handoff handling', async () => {
    chatResponder = () =>
      reply({ success: true, reply: 'Answer', sessionKey: 'sess-1', askContact: 'required' });
    contactResponder = () =>
      reply({ hasEmail: true, hasName: false, emailVerified: true, escalated: true });
    bootWidget();
    await flush();
    await openChat();
    await sendText('Question one');
    fillAndSubmit('', 'ann@example.test');
    await flush();
    expect(JSON.parse(localStorage.getItem(`odly_handoff_${WIDGET_KEY}`) as string)).toEqual({
      sessionKey: 'sess-1',
      cursor: 0,
    });
    await flush(20000);
    expect(callsTo('/messages')).toHaveLength(1);
  });

  it('a confirm answer carrying escalated:true runs the handoff handling', async () => {
    chatResponder = () =>
      reply({ success: true, reply: 'Answer', sessionKey: 'sess-1', askContact: 'required' });
    verificationResponder = (call) =>
      call.url.endsWith('/send')
        ? reply({ status: 'sent', maskedEmail: 'a***@example.test' })
        : reply({ status: 'verified', escalated: true });
    bootWidget({ emailVerification: { available: true } });
    await flush();
    await openChat();
    await sendText('Question one');
    fillAndSubmit('', 'ann@example.test');
    await flush();
    (document.querySelector('.odly-verify-input') as HTMLInputElement).value = '123456';
    (document.querySelector('.odly-verify .odly-action-btn') as HTMLButtonElement).click();
    await flush();
    expect(localStorage.getItem(`odly_handoff_${WIDGET_KEY}`)).not.toBeNull();
  });

  it('null or an absent field shows nothing (flag off behaves as before)', async () => {
    chatResponder = () => reply({ success: true, reply: 'Answer', sessionKey: 'sess-1' });
    bootWidget();
    await flush();
    await openChat();
    await sendText('Question one');
    expect(contactBox()).toBeNull();
    expect(document.getElementById('odly-send')?.hasAttribute('disabled')).toBe(false);

    chatResponder = () =>
      reply({ success: true, reply: 'Answer', sessionKey: 'sess-1', askContact: null });
    await sendText('Question two');
    expect(contactBox()).toBeNull();
  });

  it('a silent turn (empty reply) renders no empty bubble', async () => {
    chatResponder = () => reply({ success: true, reply: '', sessionKey: 'sess-1' });
    bootWidget();
    await flush();
    await openChat();
    await sendText('Thanks!');
    const assistant = Array.from(document.querySelectorAll('.odly-msg-assistant'));
    expect(assistant.map((el) => el.textContent)).toEqual([]);
    expect(document.querySelectorAll('.odly-typing')).toHaveLength(0);
  });

  it('a polling re-render keeps focus and caret in the contact Name input', async () => {
    // Escalated (polling for the team's replies) with the optional line open.
    chatResponder = () =>
      reply({
        success: true,
        reply: 'Answer',
        sessionKey: 'sess-1',
        escalated: true,
        askContact: 'optional',
      });
    messagesResponder = () =>
      reply({ success: true, messages: [{ id: 5, role: 'agent', content: 'An agent here' }] });
    bootWidget();
    await flush();
    await openChat();
    await sendText('Question one');
    const name = document.querySelector('.odly-contact-name') as HTMLInputElement;
    name.focus();
    name.value = 'Ann Example';
    name.dispatchEvent(new Event('input'));
    name.setSelectionRange(3, 3);
    await flush(20000); // the poll brings the agent's reply: the chat re-renders
    expect(callsTo('/messages')).toHaveLength(1);
    expect(document.body.textContent).toContain('An agent here'); // CONTROL: it re-rendered
    const after = document.querySelector('.odly-contact-name') as HTMLInputElement;
    expect(after).not.toBe(name);
    expect(document.activeElement).toBe(after);
    expect(after.value).toBe('Ann Example');
    expect(after.selectionStart).toBe(3);
    expect(after.selectionEnd).toBe(3);
  });

  it('a polling re-render keeps focus in the contact Email input', async () => {
    chatResponder = () =>
      reply({
        success: true,
        reply: 'Answer',
        sessionKey: 'sess-1',
        escalated: true,
        askContact: 'optional',
      });
    messagesResponder = () =>
      reply({ success: true, messages: [{ id: 6, role: 'agent', content: 'Still here' }] });
    bootWidget();
    await flush();
    await openChat();
    await sendText('Question one');
    const email = document.querySelector('.odly-contact-email') as HTMLInputElement;
    email.focus();
    email.value = 'ann@exa';
    email.dispatchEvent(new Event('input'));
    await flush(20000);
    expect(document.body.textContent).toContain('Still here');
    const after = document.querySelector('.odly-contact-email') as HTMLInputElement;
    expect(document.activeElement).toBe(after);
    expect(after.value).toBe('ann@exa');
  });

  it('required submit with no code to confirm and no hand-over ⇒ a short confirmation line', async () => {
    chatResponder = () =>
      reply({ success: true, reply: 'Answer', sessionKey: 'sess-1', askContact: 'required' });
    contactResponder = () =>
      reply({ hasEmail: true, hasName: false, emailVerified: false, escalated: false });
    bootWidget(); // no emailVerification: the code flow is not available
    await flush();
    await openChat();
    await sendText('Question one');
    fillAndSubmit('', 'ann@example.test');
    await flush();
    expect(contactBox()).toBeNull();
    const assistant = Array.from(document.querySelectorAll('.odly-msg-assistant'));
    expect(assistant.map((el) => el.textContent)).toContain('Thanks, we have your email address.');
    expect(callsTo('/email-verification/send')).toHaveLength(0);
  });

  it('the confirmation line uses the configured text', async () => {
    chatResponder = () =>
      reply({ success: true, reply: 'Answer', sessionKey: 'sess-1', askContact: 'required' });
    contactResponder = () =>
      reply({ hasEmail: true, hasName: false, emailVerified: false, escalated: false });
    bootWidget({ contactTexts: { savedText: 'Got it, thanks!' } });
    await flush();
    await openChat();
    await sendText('Question one');
    fillAndSubmit('', 'ann@example.test');
    await flush();
    const assistant = Array.from(document.querySelectorAll('.odly-msg-assistant'));
    expect(assistant.map((el) => el.textContent)).toContain('Got it, thanks!');
  });

  it('optional submit with no hand-over adds no confirmation line (CONTROL)', async () => {
    chatResponder = () =>
      reply({ success: true, reply: 'Answer', sessionKey: 'sess-1', askContact: 'optional' });
    bootWidget();
    await flush();
    await openChat();
    await sendText('Question one');
    fillAndSubmit('', 'ann@example.test');
    await flush();
    const assistant = Array.from(document.querySelectorAll('.odly-msg-assistant'));
    expect(assistant.map((el) => el.textContent)).toEqual(['Answer']);
  });

  it('uses configured texts when the widget config has them', async () => {
    chatResponder = () =>
      reply({ success: true, reply: 'Answer', sessionKey: 'sess-1', askContact: 'optional' });
    bootWidget({ contactTexts: { optionalPrompt: 'Mail it to you as well?' } });
    await flush();
    await openChat();
    await sendText('Question one');
    expect(contactBox()?.textContent).toContain('Mail it to you as well?');
  });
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

describe('odly widget: "Connect with our team" applies askContact', () => {
  it('no email, the answer asks for contact (required) ⇒ the form, input blocked, submit posts /contact', async () => {
    chatResponder = (call) =>
      call.body?.wantsHuman
        ? reply({
            success: true,
            reply: 'Please leave your email.',
            sessionKey: 'sess-1',
            escalated: false,
            askContact: 'required',
          })
        : reply({ success: true, reply: 'Answer', sessionKey: 'sess-1' });
    bootWidget();
    await flush();
    await openChat();
    await sendText('Question one');
    clickConnect();
    await flush();
    expect(calls.filter((call) => call.url === BASE && call.body?.wantsHuman)).toHaveLength(1);
    expect(contactBox()).not.toBeNull();
    expect(document.querySelector('.odly-contact-dismiss')).toBeNull();
    expect(document.getElementById('odly-input')?.hasAttribute('disabled')).toBe(true);
    fillAndSubmit('', 'ann@example.test');
    await flush();
    expect(callsTo('/contact')).toHaveLength(1);
  });

  it('CONTROL: an answer without askContact keeps today’s behaviour (text only, no form)', async () => {
    chatResponder = (call) =>
      call.body?.wantsHuman
        ? reply({ success: true, reply: 'Please leave your email.', sessionKey: 'sess-1' })
        : reply({ success: true, reply: 'Answer', sessionKey: 'sess-1' });
    bootWidget();
    await flush();
    await openChat();
    await sendText('Question one');
    clickConnect();
    await flush();
    expect(document.body.textContent).toContain('Please leave your email.');
    expect(contactBox()).toBeNull();
    expect(document.getElementById('odly-input')?.hasAttribute('disabled')).toBe(false);
  });
});

describe('odly widget: the required form and the code before a hand-over (owner O1)', () => {
  const required = () =>
    reply({ success: true, reply: 'Answer', sessionKey: 'sess-1', askContact: 'required' });
  const skip = () => {
    const button = Array.from(document.querySelectorAll('.odly-verify .odly-action-btn')).find(
      (el) => el.textContent === 'Skip'
    ) as HTMLButtonElement | undefined;
    if (!button) throw new Error('no Skip button');
    button.click();
  };
  /** The server holds the hand-over until the address is confirmed (flag on, a mailbox). */
  const held = () =>
    reply(
      {
        success: false,
        verificationRequired: true,
        error: 'server text',
        hasEmail: true,
        emailVerified: false,
      },
      409
    );
  const CONFIRM_FIRST = 'We can connect you with the team once your email is confirmed.';
  const verifyButton = (label: string) =>
    Array.from(document.querySelectorAll('.odly-verify .odly-action-btn')).find(
      (el) => el.textContent === label
    ) as HTMLButtonElement | undefined;

  it('required → code sent → Skip, the server holds ⇒ NOT handed off, the line shown, chat open', async () => {
    chatResponder = required;
    escalateResponder = held;
    bootWidget({ emailVerification: { available: true } });
    await flush();
    await openChat();
    await sendText('Question one');
    fillAndSubmit('', 'ann@example.test');
    await flush();
    skip();
    await flush();
    expect(callsTo('/escalate')).toHaveLength(1);
    expect(handedOff()).toBe(false);
    expect(document.body.textContent).toContain(CONFIRM_FIRST);
    expect(document.querySelector('.odly-verify')).toBeNull();
    expect(document.getElementById('odly-input')?.hasAttribute('disabled')).toBe(false);
  });

  it('required → too_soon → Skip, the server holds ⇒ NOT handed off, the line shown', async () => {
    chatResponder = required;
    escalateResponder = held;
    verificationResponder = () => reply({ status: 'too_soon' });
    bootWidget({ emailVerification: { available: true } });
    await flush();
    await openChat();
    await sendText('Question one');
    fillAndSubmit('', 'ann@example.test');
    await flush();
    skip();
    await flush();
    expect(handedOff()).toBe(false);
    expect(document.body.textContent).toContain(CONFIRM_FIRST);
  });

  it('after the hold: Connect offers the code again, and "Change email" reopens the form', async () => {
    chatResponder = required;
    escalateResponder = held;
    bootWidget({ emailVerification: { available: true } });
    await flush();
    await openChat();
    await sendText('Question one');
    fillAndSubmit('', 'ann@example.test');
    await flush();
    skip();
    await flush();
    const sendsBefore = calls.filter((call) =>
      call.url.endsWith('/email-verification/send')
    ).length;
    clickConnect();
    await flush();
    expect(verifyButton('Send code')).toBeDefined();
    verifyButton('Send code')?.click();
    await flush();
    expect(calls.filter((call) => call.url.endsWith('/email-verification/send'))).toHaveLength(
      sendsBefore + 1
    );
    verifyButton('Change email')?.click();
    await flush();
    expect(document.querySelector('.odly-verify')).toBeNull();
    expect(contactBox()).not.toBeNull();
    fillAndSubmit('', 'ann.new@example.test');
    await flush();
    expect(callsTo('/contact')).toHaveLength(2);
  });

  it('CONTROL: the server hands over (flag off, or no mailbox) ⇒ Skip still ends handed off', async () => {
    chatResponder = required;
    bootWidget({ emailVerification: { available: true } });
    await flush();
    await openChat();
    await sendText('Question one');
    fillAndSubmit('', 'ann@example.test');
    await flush();
    expect(document.querySelector('.odly-verify-input')).not.toBeNull();
    expect(handedOff()).toBe(false);
    skip();
    await flush();
    expect(callsTo('/escalate')).toHaveLength(1);
    expect(handedOff()).toBe(true);
  });

  it('CONTROL: too_soon → Skip, the server hands over ⇒ handed off', async () => {
    chatResponder = required;
    verificationResponder = () => reply({ status: 'too_soon' });
    bootWidget({ emailVerification: { available: true } });
    await flush();
    await openChat();
    await sendText('Question one');
    fillAndSubmit('', 'ann@example.test');
    await flush();
    expect(document.querySelector('.odly-verify-error')?.textContent).toBeTruthy();
    skip();
    await flush();
    expect(callsTo('/escalate')).toHaveLength(1);
    expect(handedOff()).toBe(true);
  });

  it('required → the right code ⇒ handed off by the confirmation, /escalate NOT called', async () => {
    chatResponder = required;
    verificationResponder = (call) =>
      call.url.endsWith('/send')
        ? reply({ status: 'sent', maskedEmail: 'a***@example.test' })
        : reply({ status: 'verified', escalated: true });
    bootWidget({ emailVerification: { available: true } });
    await flush();
    await openChat();
    await sendText('Question one');
    fillAndSubmit('', 'ann@example.test');
    await flush();
    (document.querySelector('.odly-verify-input') as HTMLInputElement).value = '123456';
    (document.querySelector('.odly-verify .odly-action-btn') as HTMLButtonElement).click();
    await flush();
    expect(handedOff()).toBe(true);
    expect(callsTo('/escalate')).toHaveLength(0);
  });
});

describe('odly widget: "Change email" and the send error only while the server holds the hand-over', () => {
  const verifyButton = (label: string) =>
    Array.from(document.querySelectorAll('.odly-verify .odly-action-btn')).find(
      (el) => el.textContent === label
    ) as HTMLButtonElement | undefined;
  const held = () =>
    reply(
      { success: false, verificationRequired: true, hasEmail: true, emailVerified: false },
      409
    );
  const CODE_NOT_SENT = 'We could not send a code. Please check the address or try again later.';
  const SKIP_AND_CONTINUE = 'We could not send a code right now. You can skip and continue.';

  /** A chat with an address on file (the server says so) and no hand-over pending. */
  const withAddress = async () => {
    chatResponder = () =>
      reply({ success: true, reply: 'Answer', sessionKey: 'sess-1', hasEmail: true });
    bootWidget({ emailVerification: { available: true } });
    await flush();
    await openChat();
    await sendText('Question one');
  };

  it('flag-off shape (no askContact, /escalate 200): the Connect code offer has no Change email', async () => {
    await withAddress();
    clickConnect();
    await flush();
    expect(verifyButton('Send code')).toBeDefined();
    expect(verifyButton('Change email')).toBeUndefined();
    // And a failed send keeps today's wording.
    verificationResponder = () => reply({ status: 'limit_reached' });
    verifyButton('Send code')?.click();
    await flush();
    expect(document.querySelector('.odly-verify-error')?.textContent).toBe(SKIP_AND_CONTINUE);
    verifyButton('Skip')?.click();
    await flush();
    expect(handedOff()).toBe(true);
  });

  it('after a 409 from /escalate: Change email shown; a failed send says to check the address', async () => {
    escalateResponder = held;
    await withAddress();
    clickConnect();
    await flush();
    expect(verifyButton('Change email')).toBeUndefined();
    verifyButton('Skip')?.click();
    await flush();
    expect(handedOff()).toBe(false);
    clickConnect();
    await flush();
    expect(verifyButton('Change email')).toBeDefined();
    verificationResponder = () => reply({ status: 'limit_reached' });
    verifyButton('Send code')?.click();
    await flush();
    expect(document.querySelector('.odly-verify-error')?.textContent).toBe(CODE_NOT_SENT);
  });

  it('after askContact required: Change email shown on the code offer', async () => {
    chatResponder = () =>
      reply({ success: true, reply: 'Answer', sessionKey: 'sess-1', askContact: 'required' });
    verificationResponder = () => reply({ status: 'send_failed' });
    bootWidget({ emailVerification: { available: true } });
    await flush();
    await openChat();
    await sendText('Question one');
    fillAndSubmit('', 'ann@example.test');
    await flush();
    expect(verifyButton('Change email')).toBeDefined();
    expect(document.querySelector('.odly-verify-error')?.textContent).toBe(CODE_NOT_SENT);
  });
});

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
    expect(calls.filter((call) => call.url === BASE && call.body?.message === '123456')).toHaveLength(1);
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
