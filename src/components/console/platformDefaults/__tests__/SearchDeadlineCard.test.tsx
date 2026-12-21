/**
 * Platform Defaults → Search time limit (`searchRequestDeadline`): read from GET
 * /api/admin/platform/settings, saved with PUT …/settings/search-deadline. An older backend sends
 * no key: the GET still loads and the card says why instead of offering a save.
 */
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const puts: { url: string; body: unknown }[] = [];
const get = vi.fn<(...args: unknown[]) => Promise<unknown>>();
vi.mock('@/lib/api-client', () => ({
  apiClient: {
    put: (url: string, body: unknown) => {
      puts.push({ url, body });
      return Promise.resolve({ data: { success: true } });
    },
    get: (...args: unknown[]) => get(...args),
  },
}));
vi.mock('@/lib/toast', () => ({ toast: { failure: vi.fn(), success: vi.fn() } }));

const { SearchDeadlineCard, SEARCH_DEADLINE_NOT_DEPLOYED } = await import('../SearchDeadlineCard');
const { platformSettingsService } = await import('@/services/platformSettings.service');

const MINIMAL_SETTINGS = {
  ai: { defaultModel: { value: 'gpt-5-mini', source: 'default' } },
  storage: { driver: { value: 'local', source: 'default' } },
};

const wrap = (node: ReactNode) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      {node}
    </QueryClientProvider>
  );

beforeEach(() => {
  puts.length = 0;
  get.mockReset();
});
afterEach(cleanup);

describe('search time limit setting', () => {
  it('loads the setting from the GET', async () => {
    get.mockResolvedValue({
      data: {
        data: {
          ...MINIMAL_SETTINGS,
          searchRequestDeadline: { enabled: true, budgetMs: 2500, pageFloorMs: 800 },
        },
      },
    });
    const settings = await platformSettingsService.get();
    expect(settings.searchRequestDeadline).toEqual({
      enabled: true,
      budgetMs: 2500,
      pageFloorMs: 800,
    });
  });

  it('tolerates a backend without the key, and fills defaults for a bad field', async () => {
    get.mockResolvedValue({ data: { data: MINIMAL_SETTINGS } });
    const settings = await platformSettingsService.get();
    expect(settings.searchRequestDeadline).toBeUndefined();
    get.mockResolvedValue({
      data: { data: { ...MINIMAL_SETTINGS, searchRequestDeadline: { budgetMs: 99999 } } },
    });
    expect((await platformSettingsService.get()).searchRequestDeadline).toEqual({
      enabled: false,
      budgetMs: 3000,
      pageFloorMs: 1000,
    });
  });

  it('says why and offers no save when the backend lacks it', () => {
    wrap(<SearchDeadlineCard setting={undefined} />);
    expect(screen.getByText(SEARCH_DEADLINE_NOT_DEPLOYED)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  });

  it('saves the switch and both limits with PUT /search-deadline', async () => {
    wrap(<SearchDeadlineCard setting={{ enabled: false, budgetMs: 3000, pageFloorMs: 1000 }} />);
    fireEvent.click(screen.getByRole('switch'));
    fireEvent.change(screen.getByLabelText(/Request time limit/), { target: { value: '4000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0]).toEqual({
      url: '/api/admin/platform/settings/search-deadline',
      body: { enabled: true, budgetMs: 4000, pageFloorMs: 1000 },
    });
  });

  it('refuses a value outside the range', () => {
    wrap(<SearchDeadlineCard setting={{ enabled: false, budgetMs: 3000, pageFloorMs: 1000 }} />);
    fireEvent.change(screen.getByLabelText(/Time always left for the page/), {
      target: { value: '50' },
    });
    const save = screen.getByRole('button', { name: 'Save' });
    expect(save.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(save);
    expect(puts).toHaveLength(0);
  });

  it('shows the saved values again when they change (after a save the query refetches)', () => {
    const view = wrap(
      <SearchDeadlineCard setting={{ enabled: false, budgetMs: 3000, pageFloorMs: 1000 }} />
    );
    view.rerender(
      <QueryClientProvider client={new QueryClient()}>
        <SearchDeadlineCard setting={{ enabled: true, budgetMs: 4500, pageFloorMs: 700 }} />
      </QueryClientProvider>
    );
    expect(screen.getByLabelText(/Request time limit/)).toHaveProperty('value', '4500');
    expect(screen.getByLabelText(/Time always left for the page/)).toHaveProperty('value', '700');
  });
});
