import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { OAuthCallbackPage } from '../OAuthCallbackPage';

const deliver = async () => {
  for (let turn = 0; turn < 5; turn += 1) {
    await act(() => new Promise<void>((resolve) => setImmediate(resolve)));
  }
};
const mount = (query: string) => {
  window.history.replaceState(null, '', `/oauth/microsoft/callback${query}`);
  return render(
    <StrictMode>
      <MemoryRouter initialEntries={[`/oauth/microsoft/callback${query}`]}>
        <OAuthCallbackPage provider="microsoft" />
      </MemoryRouter>
    </StrictMode>
  );
};

describe('the Microsoft callback page', () => {
  const heard: Array<{ channel: string; data: unknown }> = [];
  const channels: BroadcastChannel[] = [];
  let acknowledge = true;

  beforeEach(() => {
    sessionStorage.clear();
    heard.length = 0;
    acknowledge = true;
    vi.spyOn(window, 'close').mockImplementation(() => undefined);
    for (const name of ['gmail_oauth', 'microsoft_oauth']) {
      const channel = new BroadcastChannel(name);
      channel.onmessage = (event: MessageEvent) => {
        heard.push({ channel: name, data: event.data });
        const { state } = event.data as { state: string };
        if (acknowledge) channel.postMessage({ type: 'MICROSOFT_OAUTH_ACK', state });
      };
      channels.push(channel);
    }
  });
  afterEach(() => {
    cleanup();
    for (const channel of channels.splice(0)) channel.close();
    vi.restoreAllMocks();
    sessionStorage.clear();
    window.history.replaceState(null, '', '/');
  });

  it('hands the code to Microsoft only, once, and clears the address bar', async () => {
    mount('?code=c1&state=s1');
    await deliver();
    expect(heard).toEqual([
      {
        channel: 'microsoft_oauth',
        data: { type: 'MICROSOFT_OAUTH_SUCCESS', code: 'c1', state: 's1' },
      },
    ]);
    expect(window.location.search).toBe('');
    expect(screen.getByRole('status')).toHaveTextContent(/Odly is connecting the mailbox/);
  });

  it('a stale Gmail redirect in this tab does not take the Microsoft code', async () => {
    sessionStorage.setItem('gmail_oauth_pending_config', '{}');
    mount('?code=c1&state=s1');
    await deliver();
    expect(sessionStorage.getItem('gmail_oauth_payload')).toBeNull();
    expect(sessionStorage.getItem('gmail_oauth_pending_config')).toBe('{}');
    expect(heard.map((each) => each.channel)).toEqual(['microsoft_oauth']);
  });

  it('a Microsoft redirect keeps the code under the Microsoft key only', () => {
    sessionStorage.setItem('microsoft_oauth_pending_config', '{}');
    sessionStorage.setItem('gmail_oauth_pending_config', '{}');
    mount('?code=c1&state=s1');
    expect(JSON.parse(sessionStorage.getItem('microsoft_oauth_payload') ?? '')).toEqual({
      code: 'c1',
      state: 's1',
    });
    expect(sessionStorage.getItem('gmail_oauth_payload')).toBeNull();
    expect(heard).toEqual([]);
    // Nothing is connected yet, and this is not a window that closes.
    expect(screen.getByRole('status')).toHaveTextContent(/Going back to Odly to connect/);
    expect(document.body.textContent).not.toMatch(/successful|close automatically/);
  });

  it.each([
    ['error=access_denied&error_description=AADSTS65004%3A+raw+words', /did not give Odly access/],
    ['error=access_denied&error_description=AADSTS90094%3A+raw+words', /administrator must/],
    ['error=consent_required&error_description=raw+words', /administrator must/],
    ['error=interaction_required', /one more step/],
    ['error=access_denied&error_description=AADSTS65001%3A+raw+words', /administrator must/],
  ])('%s: own words, nothing raw on screen, in the address or to the app', async (query, text) => {
    mount(`?${query}&state=s1`);
    await deliver();
    expect(screen.getByRole('alert')).toHaveTextContent(text);
    expect(document.body.textContent).not.toMatch(/AADSTS|raw words/);
    expect(window.location.search).toBe('');
    expect(JSON.stringify(heard)).not.toMatch(/AADSTS|raw words/);
    expect(heard).toHaveLength(1);
  });

  it('a refused full-page sign-in offers the way back (a tab cannot close itself)', () => {
    sessionStorage.setItem('microsoft_oauth_pending_config', '{}');
    mount('?error=access_denied&state=s1');
    expect(screen.getByRole('button', { name: 'Back to Odly' })).toBeInTheDocument();
    expect(sessionStorage.getItem('microsoft_oauth_pending_config')).toBeNull();
  });

  it('opened again without a code (refresh, back): nothing is sent', async () => {
    mount('');
    await deliver();
    expect(heard).toEqual([]);
    expect(screen.getByRole('alert')).toHaveTextContent(/no longer open/);
  });
});
