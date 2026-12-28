/**
 * Platform Defaults → Confluence removals: a share 1–100 and hours 1–168, saved with PUT
 * /api/admin/platform/settings/confluence-removal-hold. An older backend: no input, only why.
 */
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const puts: { url: string; body: unknown }[] = [];
let putFails: Error | null = null;
const toastFailure = vi.fn<(scope: string, error: unknown) => void>();
vi.mock('@/lib/api-client', () => ({
  apiClient: {
    put: (url: string, body: unknown) => {
      puts.push({ url, body });
      return putFails ? Promise.reject(putFails) : Promise.resolve({ data: { success: true } });
    },
    get: () => new Promise(() => undefined),
  },
}));
vi.mock('@/lib/toast', () => ({
  toast: {
    failure: (scope: string, error: unknown) => toastFailure(scope, error),
    success: () => undefined,
  },
}));

const { ConfluenceRemovalHoldCard, CONFLUENCE_REMOVAL_HOLD_NOT_DEPLOYED } = await import(
  '../ConfluenceRemovalHoldCard'
);
const { normalizeConfluenceRemovalHold } = await import('@/services/platformSettings.service');

const wrap = (node: ReactNode) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      {node}
    </QueryClientProvider>
  );

const SETTING = {
  sharePercent: { value: 50, source: 'default' as const },
  windowHours: { value: 24, source: 'default' as const },
  minPages: 5,
};
const hours = () => screen.getByLabelText(/Count the pages gone in the last/);
const field = () => screen.getByLabelText(/Keep the pages from this share/);

beforeEach(() => {
  puts.length = 0;
  putFails = null;
  toastFailure.mockReset();
});
afterEach(cleanup);

describe('ConfluenceRemovalHoldCard', () => {
  it('shows the value and saves a new one', async () => {
    wrap(<ConfluenceRemovalHoldCard setting={SETTING} />);
    expect(field()).toHaveValue(50);
    expect(screen.getByText(/fewer than 5 pages/)).toBeInTheDocument();
    expect(hours()).toHaveValue(24);
    fireEvent.change(field(), { target: { value: '30' } });
    fireEvent.change(hours(), { target: { value: '48' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0]).toEqual({
      url: '/api/admin/platform/settings/confluence-removal-hold',
      body: { sharePercent: 30, windowHours: 48 },
    });
  });

  it('refuses 0, 101, a fraction or blank', () => {
    wrap(<ConfluenceRemovalHoldCard setting={SETTING} />);
    for (const bad of ['0', '101', '1.5', '']) {
      fireEvent.change(field(), { target: { value: bad } });
      expect(screen.getByRole('button', { name: 'Save' })).toBeInactive();
    }
    fireEvent.change(field(), { target: { value: '50' } });
    for (const bad of ['0', '169', '']) {
      fireEvent.change(hours(), { target: { value: bad } });
      expect(screen.getByRole('button', { name: 'Save' })).toBeInactive();
    }
    expect(puts).toHaveLength(0);
  });

  it('a failed save is reported', async () => {
    putFails = new Error('nope');
    wrap(<ConfluenceRemovalHoldCard setting={SETTING} />);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(toastFailure).toHaveBeenCalledTimes(1));
  });

  it('an older backend: no input, says why', () => {
    wrap(<ConfluenceRemovalHoldCard setting={normalizeConfluenceRemovalHold(undefined)} />);
    expect(screen.queryByRole('spinbutton')).toBeNull();
    expect(screen.getByText(CONFLUENCE_REMOVAL_HOLD_NOT_DEPLOYED)).toBeInTheDocument();
  });

  it('reads the server block; any other shape is absent', () => {
    expect(normalizeConfluenceRemovalHold(SETTING)).toEqual(SETTING);
    expect(normalizeConfluenceRemovalHold({ sharePercent: 50 })).toBeUndefined();
  });
});
