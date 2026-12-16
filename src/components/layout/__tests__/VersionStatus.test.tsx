/**
 * The chip's dot says whether this tab still runs the deployed FE bundle: the entry script the page
 * loaded against the one a fresh /index.html names. It must not read a gap between the FE and BE
 * version numbers as staleness — the two repos count their own versions (FE 1.1.182 next to BE
 * 1.2.3 was a current pair on staging 2026-12-16 and still showed the yellow dot).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { CHECK_MIN_INTERVAL_MS } from '@/hooks/useStaleBundle';

const be = vi.hoisted(() => ({
  data: undefined as undefined | { version: string; gitSha: string; buildTime: string },
}));
vi.mock('@/hooks/useBackendVersion', () => ({ useBackendVersion: () => ({ data: be.data }) }));

const { VersionStatus } = await import('../VersionStatus');

const page = (entry: string) =>
  `<!doctype html><html><head><script type="module" crossorigin src="${entry}"></script></head><body></body></html>`;
const served = (entry: string) =>
  Promise.resolve(
    new Response(page(entry), { status: 200, headers: { 'content-type': 'text/html' } })
  );

let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;
let loadedScript: HTMLScriptElement;

const loadEntry = (src: string) => {
  loadedScript = document.createElement('script');
  loadedScript.type = 'module';
  loadedScript.setAttribute('src', src);
  document.head.appendChild(loadedScript);
};

beforeEach(() => {
  vi.stubGlobal('__APP_VERSION__', '1.1.182');
  vi.stubGlobal('__GIT_SHA__', 'dev');
  vi.stubGlobal('__BUILD_TIME__', 'unknown');
  be.data = { version: '1.2.3', gitSha: 'dev', buildTime: 'unknown' };
  fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetchMock);
  loadEntry('/assets/index-AAA.js');
});

afterEach(() => {
  loadedScript.remove();
  vi.restoreAllMocks();
});

const chip = () => screen.getByRole('button');
const dot = () => chip().querySelector('span[aria-hidden]');
const settled = () => waitFor(() => expect(chip().getAttribute('title')).not.toMatch(/^Checking…/));

describe('VersionStatus — is this tab on the deployed bundle?', () => {
  it('same entry script: green, even with FE 1.1.182 next to BE 1.2.3; both versions listed', async () => {
    fetchMock.mockReturnValue(served('/assets/index-AAA.js'));
    render(<VersionStatus />);
    await settled();
    expect(chip().getAttribute('title')).toMatch(/^App up to date/);
    expect(chip().getAttribute('title')).not.toMatch(/drift|stale|refresh/i);
    expect(dot()).toHaveClass('bg-success');
    expect(fetchMock).toHaveBeenCalledWith(
      '/index.html',
      expect.objectContaining({ cache: 'no-store' })
    );
    fireEvent.click(chip());
    const details = screen.getByRole('dialog', { name: 'Version details' });
    expect(details).toHaveTextContent('v1.2.3');
    expect(details).toHaveTextContent('v1.1.182');
  });

  it('the host serves a different entry script: yellow, with the hard refresh hint', async () => {
    fetchMock.mockReturnValue(served('/assets/index-BBB.js'));
    render(<VersionStatus />);
    await settled();
    expect(chip().getAttribute('title')).toMatch(/hard refresh/);
    expect(dot()).toHaveClass('bg-warning');
  });

  it.each([
    ['the read fails', () => Promise.reject(new Error('offline'))],
    [
      // An error page that names some other script is not "a new deploy".
      'the host answers 404',
      () => Promise.resolve(new Response(page('/assets/index-ZZZ.js'), { status: 404 })),
    ],
    ['the page names no entry script', () => Promise.resolve(new Response('<html></html>'))],
  ])('no verdict when %s: grey, never the hint', async (_why, answer) => {
    fetchMock.mockImplementation(answer);
    render(<VersionStatus />);
    await settled();
    expect(chip().getAttribute('title')).toMatch(/^Could not check/);
    expect(chip().getAttribute('title')).not.toMatch(/refresh/i);
    expect(dot()).toHaveClass('bg-muted-foreground/40');
  });

  it('no built entry in this tab (the dev server): no read, no verdict', async () => {
    loadedScript.setAttribute('src', '/src/main.tsx');
    render(<VersionStatus />);
    await settled();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(dot()).toHaveClass('bg-muted-foreground/40');
  });

  it('focus asks again at most once per interval, and then sees a new deploy', async () => {
    let now = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    fetchMock.mockReturnValue(served('/assets/index-AAA.js'));
    render(<VersionStatus />);
    await settled();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fetchMock.mockReturnValue(served('/assets/index-BBB.js'));
    now += CHECK_MIN_INTERVAL_MS - 1;
    act(() => {
      window.dispatchEvent(new Event('focus'));
      window.dispatchEvent(new Event('focus'));
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(dot()).toHaveClass('bg-success');

    now += 1;
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(dot()).toHaveClass('bg-warning'));
  });
});
