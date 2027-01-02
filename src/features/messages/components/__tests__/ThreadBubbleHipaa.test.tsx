import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { ThreadBubble } from '../ThreadBubble';
import { imageProxyBase, sanitizeEmailHtml } from '@/lib/emailHtml';
import { proxyRemoteImages } from '../messageDetailConstants';
import * as remotePictures from '../hasRemotePictures';
import { useHipaaModeStore } from '@/stores/hipaaModeStore';

const MAIL =
  '<div style="background-image:url(https://c.example/bg.png)">' +
  '<p>Hello</p><img src="https://c.example/a.png" alt="remote"><img src="cid:logo1" alt="logo"></div>';
const show = (html = MAIL) =>
  render(<ThreadBubble content="Hello" html={html} isAgent={false} eventId={7} />).container;

afterEach(() => useHipaaModeStore.setState({ hipaaMode: false, settled: false }));

describe('pictures in mail', () => {
  it('on: remote pictures are not asked for, a note says so, and cid pictures stay', () => {
    useHipaaModeStore.setState({ hipaaMode: true, settled: true });
    const root = show();
    expect(root.innerHTML).not.toContain('c.example');
    expect(root.querySelectorAll('img')).toHaveLength(1);
    expect(root.querySelector('img')?.getAttribute('src')).toContain('?cid=logo1');
    expect(screen.getByRole('note').textContent).toContain('Off in HIPAA mode');
    expect(screen.getByText('Hello')).toBeInTheDocument();
  });
  it('on: the mail is searched for pictures once, not at every render', () => {
    const search = vi.spyOn(remotePictures, 'hasRemotePictures');
    const bubble = (html: string, isAgent: boolean) => (
      <ThreadBubble content="Hello" html={html} isAgent={isAgent} eventId={7} />
    );
    const { rerender } = render(bubble(MAIL, false));
    expect(search).not.toHaveBeenCalled(); // off
    act(() => useHipaaModeStore.setState({ hipaaMode: true, settled: true }));
    rerender(bubble(MAIL, true));
    rerender(bubble(MAIL, false));
    expect(search).toHaveBeenCalledTimes(1);
    rerender(bubble('<p>Hello</p>', false));
    expect(search).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('note')).toBeNull();
    search.mockRestore();
  });
  it('on: a mail with no remote picture has no note', () => {
    useHipaaModeStore.setState({ hipaaMode: true, settled: true });
    show('<p>Hello <img src="cid:logo1"></p>');
    expect(screen.queryByRole('note')).toBeNull();
  });
  describe.each([true, false])('mode %s: mail text is never changed', (on) => {
    it.each([
      ['<p>Our URL (https://shop.example/x) is new</p>', 'Our URL (https://shop.example/x) is new'],
      [
        '<p>use curl (see notes. Dose 5 mg<br><a href="https://x.example">link</a> and more :)</p>',
        'use curl (see notes. Dose 5 mglink and more :)',
      ],
      ['<p>background:url(https://c.example/a.png)</p>', 'background:url(https://c.example/a.png)'],
      [
        `<p><img alt="src='" src="https://c.example/a.png">I don't know, it isn't 5 mg</p>`,
        `I don't know, it isn't 5 mg`,
      ],
      [
        `<p title="url(https://c.example/a">Dose 5 mg</p><p>and more :)</p>`,
        'Dose 5 mgand more :)',
      ],
    ])('%s', (html, text) => {
      useHipaaModeStore.setState({ hipaaMode: on, settled: true });
      // A copy: the note is taken out of it, and React still owns the real one.
      const root = show(html).cloneNode(true) as HTMLElement;
      root.querySelector('[role="note"]')?.remove();
      expect(root.textContent).toBe(text);
    });
  });

  it('on: a web address in the text is no picture, so there is no note', () => {
    useHipaaModeStore.setState({ hipaaMode: true, settled: true });
    show('<p>Our URL (https://shop.example/x) is new</p>');
    expect(screen.queryByRole('note')).toBeNull();
  });

  describe('style pictures', () => {
    const FORMS = [
      ['plain', `<p style="background:#eee url(https://c.example/a.png)">Hi</p>`],
      ['single quotes', `<p style="background:#eee url('https://c.example/a.png')">Hi</p>`],
      ['double quotes', `<p style='background:#eee url("https://c.example/a.png")'>Hi</p>`],
      [
        'HTML entities',
        `<p style="background:#eee &#117;rl(&quot;https://c.example/a.png&quot;)">Hi</p>`,
      ],
      ['CSS escape', `<p style="background:#eee u\\72l(https://c.example/a.png)">Hi</p>`],
      [
        'an escape that makes an escape',
        `<p style="background:#eee u\\5c 72l(https://c.example/a.png)">Hi</p>`,
      ],
      ['a comment', `<p style="background:#eee u/**/rl(https://c.example/a.png)">Hi</p>`],
      ['protocol-relative', `<p style="background:#eee url(//c.example/a.png)">Hi</p>`],
      ['a bracket in quotes', `<p style="background:#eee url('https://c.example/a).png')">Hi</p>`],
      ['not closed', `<p style="background:#eee url(https://c.example/a.png">Hi</p>`],
      ['image-set text', `<p style="background:image-set('https://c.example/a.png' 1x)">Hi</p>`],
      [
        'image-set without slashes',
        `<p style="background:image-set('https:c.example/a.png' 1x)">Hi</p>`,
      ],
      [
        'image-set url',
        `<p style="background:-webkit-image-set(url(https://c.example/a.png) 1x)">Hi</p>`,
      ],
      ['src()', `<p style="background:src('https://c.example/a.png')">Hi</p>`],
      ['a font name', `<p style="font-family:'url(https://c.example/a.png)'">Hi</p>`],
      ['@import', `<p style="background:red @import 'https://c.example/a.css'">Hi</p>`],
      ['style block', `<style>p{background:url(https://c.example/a.png)}</style><p>Hi</p>`],
      ['style block @import', `<style>@import "https://c.example/a.css";</style><p>Hi</p>`],
      [
        'background attribute',
        `<table background="https://c.example/a.png"><tr><td>Hi</td></tr></table>`,
      ],
      [
        'a picture of our own address',
        `<p>Hi<img src="/api/messages/events/7/image?src=https://c.example/a.png"></p>`,
      ],
      ['protocol-relative picture', `<p>Hi<img src="//c.example/a.png"></p>`],
    ];
    it.each(FORMS)('on: %s is not asked for, and the text stays', (_name, html) => {
      useHipaaModeStore.setState({ hipaaMode: true, settled: true });
      // A copy: the note is taken out of it, and React still owns the real one.
      const root = show(html).cloneNode(true) as HTMLElement;
      root.querySelector('[role="note"]')?.remove();
      expect(root.innerHTML).not.toContain('c.example');
      expect(root.innerHTML).not.toContain('image?src=');
      expect(root.textContent).toBe('Hi');
    });
    it('on: the rest of the declaration stays (a dark background under white text)', () => {
      useHipaaModeStore.setState({ hipaaMode: true, settled: true });
      const html = show(
        '<p style="background:#333 url(https://c.example/a.png);color:#fff">Hi</p>'
      ).innerHTML;
      expect(html).toContain('background: #333 none');
      expect(html).toContain('color: #fff');
    });
    it.each(FORMS.slice(0, 5))('off: %s goes through our server', (_name, html) => {
      expect(show(html).innerHTML).toContain('image?src=https%3A%2F%2Fc.example%2Fa.png');
    });
  });

  it('off: every picture goes through our server and there is no note', () => {
    const root = show();
    expect(root.querySelectorAll('img')).toHaveLength(2);
    expect(root.innerHTML).toContain('image?src=https%3A%2F%2Fc.example%2Fa.png');
    expect(screen.queryByRole('note')).toBeNull();
  });
});

describe.each([true, false])('each layer alone, remote pictures blocked: %s', (blockRemote) => {
  const api = 'https://api.example';
  const proxied = (key: string) =>
    `<img src="${imageProxyBase({ eventId: 7, apiBaseUrl: api })}?${key}=x">`;
  it('the address rewrite never writes a remote picture address', () => {
    const html = '<img src="https://c.example/a.png">';
    expect(proxyRemoteImages(html, 7, api, null, blockRemote) === html).toBe(blockRemote);
  });
  it('the cleaner keeps only pictures the mail carried, even at our own address', () => {
    const clean = (html: string) =>
      sanitizeEmailHtml(html, { eventId: 7, apiBaseUrl: api, blockRemote });
    expect(clean(proxied('cid'))).toContain('<img');
    expect(clean(proxied('src')).includes('<img')).toBe(!blockRemote);
  });
});
