/**
 * Platform Defaults → Mail import → AI queues (`queue.ai_rates`, 2026-12-18): the per-minute rate
 * of a Reanalyse (one thread or a selection) and of the team pick for mail held in Needs Routing.
 * Today's fixed values are the defaults; an older backend shows neither.
 */
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const puts: { url: string; body: unknown }[] = [];
vi.mock('@/lib/api-client', () => ({
  apiClient: {
    put: (url: string, body: unknown) => {
      puts.push({ url, body });
      return Promise.resolve({ data: { success: true } });
    },
    get: () => new Promise(() => undefined),
  },
}));
vi.mock('@/lib/toast', () => ({ toast: { failure: () => undefined, success: () => undefined } }));

const { IngestionCard } = await import('../IngestionCard');
const { normalizeIngestion } = await import('@/services/platformSettings.service');

const wrap = (node: React.ReactElement) =>
  render(<QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>);
const BUDGET = {
  importRunBudgetMinutes: { value: 7, source: 'default' as const, min: 1, max: 30 },
};
const AI = {
  reanalysePerMinute: { value: 10, source: 'default' as const, min: 1, max: 300 },
  heldPickPerMinute: { value: 60, source: 'default' as const, min: 10, max: 600 },
};
const reanalyse = () => screen.getByLabelText(/Reanalyse: threads per minute/);
const heldPick = () => screen.getByLabelText(/Team pick for held mail/);
const save = () => screen.getByRole('button', { name: 'Save' });

beforeEach(() => {
  puts.length = 0;
});
afterEach(cleanup);

describe('Mail import: AI queue rates', () => {
  it('are read from the answer and shown at their defaults under "AI queues"', () => {
    const read = normalizeIngestion({ ...BUDGET, ...AI });
    expect(read?.reanalysePerMinute).toEqual(AI.reanalysePerMinute);
    expect(read?.heldPickPerMinute).toEqual(AI.heldPickPerMinute);
    wrap(<IngestionCard ingestion={read ?? undefined} />);
    expect(screen.getByText('AI queues')).toBeInTheDocument();
    expect(reanalyse()).toHaveValue(10);
    expect(heldPick()).toHaveValue(60);
  });

  it('a changed Reanalyse rate is saved alone', async () => {
    wrap(<IngestionCard ingestion={{ ...BUDGET, ...AI }} />);
    fireEvent.change(reanalyse(), { target: { value: '60' } });
    fireEvent.click(save());
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0]).toEqual({
      url: '/api/admin/platform/settings/ingestion',
      body: { reanalysePerMinute: 60 },
    });
  });

  it('both changed are sent together', async () => {
    wrap(<IngestionCard ingestion={{ ...BUDGET, ...AI }} />);
    fireEvent.change(reanalyse(), { target: { value: '30' } });
    fireEvent.change(heldPick(), { target: { value: '240' } });
    fireEvent.click(save());
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0].body).toEqual({ reanalysePerMinute: 30, heldPickPerMinute: 240 });
  });

  it.each([
    ['reanalyse', '0'],
    ['reanalyse', '301'],
    ['held', '9'],
    ['held', '601'],
    ['held', '20.5'],
  ])('%s %s is refused before it is sent', (field, value) => {
    wrap(<IngestionCard ingestion={{ ...BUDGET, ...AI }} />);
    fireEvent.change(field === 'reanalyse' ? reanalyse() : heldPick(), { target: { value } });
    expect(save()).toBeInactive();
    expect(puts).toHaveLength(0);
  });

  it('an older server without them: no section, no fields', () => {
    wrap(<IngestionCard ingestion={BUDGET} />);
    expect(screen.queryByText('AI queues')).toBeNull();
    expect(screen.queryByLabelText(/Reanalyse: threads per minute/)).toBeNull();
  });
});
