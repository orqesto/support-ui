import { readFileSync } from 'fs';
import path from 'path';
import { runInThisContext } from 'vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The embeddable widget (public/widget/odly-widget.js) runs here in jsdom with a stubbed fetch.
// These tests pin the hand-over note: every path that hands the chat to the team without a reply
// text of its own (the contact form, the email code) tells the visitor so, with the tracking
// link when the server sends one — as "Connect with our team" always did. All data is invented.

const WIDGET_SOURCE = readFileSync(
  path.resolve(__dirname, '../../public/widget/odly-widget.js'),
  'utf8'
);
const WIDGET_KEY = 'wk-note';
const API_URL = 'https://api.example.test';
const BASE = `${API_URL}/api/public/chat/${WIDGET_KEY}`;
const HANDOFF_NOTE = 'You’re connected — a member of our team will follow up by email.';
const SAVED_LINE = 'Thanks, we have your email address.';
const TRACK_URL = 'https://app.example.test/track/shop/team/9?t=tok';

interface FakeResponse {
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
}

function reply(body: unknown, status = 200): FakeResponse {
  return { ok: status >= 200 && status < 300, status, json: () => Promise.resolve(body) };
}

let urls: string[] = [];
let contactResponder: () => FakeResponse;
let verificationResponder: (url: string) => FakeResponse;
let escalateResponder: () => FakeResponse;
const addedListeners: Array<[string, EventListenerOrEventListenerObject]> = [];
const originalAddListener = document.addEventListener.bind(document);

function bootWidget(config: Record<string, unknown> = {}): void {
  (window as unknown as { OdlyChatWidget: unknown }).OdlyChatWidget = {
    widgetKey: WIDGET_KEY,
    apiUrl: API_URL,
  };
  const widgetConfig = { name: 'Example Shop', welcomeMessage: 'Hi!', ...config };
  window.fetch = ((url: string) => {
    urls.push(url);
    if (url.endsWith('/config'))
      return Promise.resolve(reply({ success: true, config: widgetConfig }));
    if (url === `${BASE}/contact`) return Promise.resolve(contactResponder());
    if (url === `${BASE}/escalate`) return Promise.resolve(escalateResponder());
    if (url.includes('/email-verification/')) return Promise.resolve(verificationResponder(url));
    if (url.endsWith('/messages')) return Promise.resolve(reply({ success: true, messages: [] }));
    // A held answer: the server asks for the contact form before the hand-over.
    return Promise.resolve(
      reply({ success: true, reply: 'Answer', sessionKey: 'sess-1', askContact: 'required' })
    );
  }) as unknown as typeof fetch;
  runInThisContext(WIDGET_SOURCE);
}

async function flush(ms = 0): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
}

/** Open the chat, ask one question (the server asks for the form), submit the form. */
async function askThenSubmitForm(email: string): Promise<void> {
  await flush();
  (document.getElementById('odly-toggle') as HTMLButtonElement).click();
  await flush();
  const input = document.getElementById('odly-input') as HTMLTextAreaElement;
  input.value = 'Question one';
  (document.getElementById('odly-send') as HTMLButtonElement).click();
  await flush();
  (document.querySelector('.odly-contact-email') as HTMLInputElement).value = email;
  (document.querySelector('.odly-contact-submit') as HTMLButtonElement).click();
  await flush();
}

async function enterCode(code: string): Promise<void> {
  (document.querySelector('.odly-verify-input') as HTMLInputElement).value = code;
  (document.querySelector('.odly-verify .odly-action-btn') as HTMLButtonElement).click();
  await flush();
}

const assistantTexts = (): string[] =>
  Array.from(document.querySelectorAll('.odly-msg-assistant')).map((el) => el.textContent ?? '');
const notes = (): string[] => assistantTexts().filter((text) => text.startsWith(HANDOFF_NOTE));
const trackLinks = (): string[] =>
  Array.from(document.querySelectorAll<HTMLAnchorElement>('.odly-msg-assistant a'))
    .map((link) => link.href)
    .filter((href) => href.includes('/track/'));
const escalateCalls = (): string[] => urls.filter((url) => url === `${BASE}/escalate`);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  urls = [];
  localStorage.clear();
  contactResponder = () =>
    reply({ hasEmail: true, hasName: false, emailVerified: false, escalated: false });
  verificationResponder = () => reply({ status: 'sent', maskedEmail: 'a***@example.test' });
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

describe('odly widget: the contact form hands the chat over (no mailbox, no code)', () => {
  it('the visitor is told, with the tracking link — not the "we have your email" line', async () => {
    contactResponder = () =>
      reply({
        hasEmail: true,
        hasName: false,
        emailVerified: false,
        escalated: true,
        trackingUrl: TRACK_URL,
      });
    bootWidget();
    await askThenSubmitForm('ann@example.test');
    expect(document.querySelector('.odly-contact')).toBeNull();
    expect(notes()).toHaveLength(1);
    expect(trackLinks()).toEqual([TRACK_URL]);
    expect(assistantTexts()).not.toContain(SAVED_LINE);
  });

  it('no tracking link from the server ⇒ the note alone', async () => {
    contactResponder = () =>
      reply({ hasEmail: true, hasName: false, emailVerified: false, escalated: true });
    bootWidget();
    await askThenSubmitForm('ann@example.test');
    expect(assistantTexts()).toContain(HANDOFF_NOTE);
    expect(trackLinks()).toHaveLength(0);
  });

  it('CONTROL: not handed over ⇒ the "we have your email" line, no note', async () => {
    bootWidget();
    await askThenSubmitForm('ann@example.test');
    expect(assistantTexts()).toContain(SAVED_LINE);
    expect(notes()).toHaveLength(0);
  });
});

describe('odly widget: the email code hands the chat over (mailbox widget)', () => {
  it('"confirmed", then the note with the link, as the last line; /escalate not called', async () => {
    verificationResponder = (url) =>
      url.endsWith('/send')
        ? reply({ status: 'sent', maskedEmail: 'a***@example.test' })
        : reply({ status: 'verified', escalated: true, trackingUrl: TRACK_URL });
    bootWidget({ emailVerification: { available: true } });
    await askThenSubmitForm('ann@example.test');
    await enterCode('123456');
    const texts = assistantTexts();
    expect(texts.findIndex((text) => text.startsWith(HANDOFF_NOTE))).toBe(texts.length - 1);
    expect(notes()).toHaveLength(1);
    expect(trackLinks()).toEqual([TRACK_URL]);
    expect(escalateCalls()).toHaveLength(0);
  });

  it('CONTROL: the code confirms, the follow-up hand-over fails ⇒ no note', async () => {
    verificationResponder = (url) =>
      url.endsWith('/send')
        ? reply({ status: 'sent', maskedEmail: 'a***@example.test' })
        : reply({ status: 'verified', escalated: false });
    // The widget then asks /escalate itself; it fails here, so nothing is handed over.
    escalateResponder = () => reply({ success: false, error: 'Not now.' }, 500);
    bootWidget({ emailVerification: { available: true } });
    await askThenSubmitForm('ann@example.test');
    await enterCode('123456');
    expect(escalateCalls()).toHaveLength(1);
    expect(assistantTexts()).toContain('Not now.');
    expect(notes()).toHaveLength(0);
    expect(trackLinks()).toHaveLength(0);
  });

  it('CONTROL: the code confirms, then /escalate hands over ⇒ exactly one note (no double)', async () => {
    verificationResponder = (url) =>
      url.endsWith('/send')
        ? reply({ status: 'sent', maskedEmail: 'a***@example.test' })
        : reply({ status: 'verified', escalated: false });
    escalateResponder = () =>
      reply({ success: true, conversationId: 9, hasEmail: true, trackingUrl: TRACK_URL });
    bootWidget({ emailVerification: { available: true } });
    await askThenSubmitForm('ann@example.test');
    await enterCode('123456');
    expect(escalateCalls()).toHaveLength(1);
    expect(notes()).toHaveLength(1);
    expect(trackLinks()).toEqual([TRACK_URL]);
  });
});
