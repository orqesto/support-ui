import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const get = vi.fn<() => Promise<unknown>>();
const put = vi.fn<(...args: unknown[]) => Promise<unknown>>();
vi.mock('@/lib/api-client', () => ({
  apiClient: { get: () => get(), put: (...args: unknown[]) => put(...args) },
}));
const { OfflineTranslationCard } = await import('../OfflineTranslationCard');
const SAVED = { enabled: false, memoryMb: 512, minMemoryMb: 400, maxMemoryMb: 1024 };
const show = (languages: string[], more = {}) => {
  get.mockResolvedValue({ data: { data: { ...SAVED, languages, ...more } } });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <OfflineTranslationCard />
    </QueryClientProvider>
  );
};
beforeEach(() => {
  put.mockReset().mockResolvedValue({});
});
afterEach(cleanup);

describe('OfflineTranslationCard', () => {
  it('sends only what changed', async () => {
    show(['es', 'de']);
    await screen.findByText(/ES, DE to English/);
    expect(screen.getByRole('button', { name: 'Save' })).toBeInactive();
    fireEvent.click(screen.getByLabelText('Offline translation'));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(put).toHaveBeenCalledWith('/api/admin/platform/settings/offline-translation', {
        enabled: true,
      })
    );
  });

  it('refuses a limit out of range', async () => {
    show(['es']);
    fireEvent.change(await screen.findByLabelText('Memory limit (MB)'), {
      target: { value: '100' },
    });
    await screen.findByText('Enter a whole number from 400 to 1024.');
    expect(screen.getByRole('button', { name: 'Save' })).toBeInactive();
  });

  it('says that a server has no files, and that an older one lacks the setting', async () => {
    show([]);
    await screen.findByText(/no language files/);
    cleanup();
    get.mockRejectedValue(new Error('404'));
    render(
      <QueryClientProvider client={new QueryClient()}>
        <OfflineTranslationCard />
      </QueryClientProvider>
    );
    await screen.findByText(/could not be loaded/);
  });
});
