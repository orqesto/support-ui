import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';

vi.mock('@marsidev/react-turnstile', () => ({
  Turnstile: ({ siteKey }: { siteKey: string }) => <div data-testid="widget">{siteKey}</div>,
}));
const { Turnstile, isTurnstileConfigured } = await import('../Turnstile');
const { useHipaaModeStore } = await import('@/stores/hipaaModeStore');

const html = () => render(<Turnstile onSuccess={() => undefined} />).container.innerHTML;

beforeEach(() => vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'site-key'));
afterEach(() => {
  vi.unstubAllEnvs();
  useHipaaModeStore.setState({ hipaaMode: false, settled: false });
});

describe('the bot check', () => {
  it('waits for the server: no widget, so no Cloudflare script, before the answer', () => {
    expect(html()).toBe('');
  });
  it('off: the widget, exactly as before', () => {
    useHipaaModeStore.setState({ hipaaMode: false, settled: true });
    expect(html()).toBe('<div data-testid="widget">site-key</div>');
    expect(isTurnstileConfigured()).toBe(true);
  });
  it('on: no widget and no token asked for', () => {
    useHipaaModeStore.setState({ hipaaMode: true, settled: true });
    expect(html()).toBe('');
    expect(isTurnstileConfigured()).toBe(false);
  });
});
