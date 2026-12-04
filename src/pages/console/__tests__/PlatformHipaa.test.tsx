import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const get = vi.fn<(url: string) => Promise<unknown>>();
vi.mock('@/lib/api-client', () => ({ apiClient: { get: (url: string) => get(url) } }));
const { default: PlatformHipaa } = await import('../PlatformHipaa');
const { PLATFORM_SECTIONS } = await import('@/components/console/consoleSections');

const answer = (data: unknown) => get.mockResolvedValue({ data: { success: true, data } });
const show = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PlatformHipaa />
    </QueryClientProvider>
  ).container;
beforeEach(() => get.mockReset());

describe('Platform console: HIPAA mode', () => {
  it('on: shows the mode, addresses, regions, blocked features and how to change them', async () => {
    answer({
      enabled: true,
      allowedHosts: ['mail.example.com'],
      awsRegions: ['us-east-1'],
      invalidSettings: ['HIPAA_MODE'],
      blockedFeatures: ['gmail', 'new_one'],
    });
    const root = show();
    expect(await screen.findByText('HIPAA mode is on')).toBeInTheDocument();
    for (const text of ['mail.example.com', 'us-east-1', 'Gmail sign-in and sync', 'new_one'])
      expect(screen.getByText(text)).toBeInTheDocument();
    expect(root.textContent).toContain('could not read these settings: HIPAA_MODE');
    expect(root.textContent).toContain('restart the server');
    expect(root.textContent).toContain('The frontend container needs the same HIPAA_MODE value.');
    expect(root.textContent).toContain('recreate and restart that container');
    expect(root.textContent).toContain('Google Fonts links and still allow Cloudflare');
    expect(root.querySelectorAll('button, input, select, textarea, a')).toHaveLength(0);
    expect(get).toHaveBeenCalledWith('/api/admin/platform/hipaa');
  });
  it('off: says so, and lists nothing as blocked', async () => {
    answer({
      enabled: false,
      allowedHosts: ['x.example'],
      awsRegions: [],
      invalidSettings: [],
      blockedFeatures: [],
    });
    show();
    expect(await screen.findByText('HIPAA mode is off.')).toBeInTheDocument();
    expect(screen.queryByText('x.example')).toBeNull();
  });
  it.each([undefined, {}, { enabled: 'true' }])(
    'an unreadable answer (%s) never says off',
    async (data) => {
      answer(data);
      show();
      expect(await screen.findByRole('alert')).toBeInTheDocument();
      expect(screen.queryByText('HIPAA mode is off.')).toBeNull();
    }
  );
  it('is in the menu for a global admin only', () => {
    const section = PLATFORM_SECTIONS.find((one) => one.id === 'hipaa');
    const ctx = { scope: 'platform' as const, allianceId: null, selfHostedDeployment: false };
    expect(section?.visible?.({ ...ctx, isGlobalAdmin: true })).toBe(true);
    expect(section?.visible?.({ ...ctx, isGlobalAdmin: false })).toBe(false);
  });
});
