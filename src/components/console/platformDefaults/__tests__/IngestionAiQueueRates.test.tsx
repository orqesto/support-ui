/**
 * Platform Defaults → Mail import → AI queues (`queue.ai_rates`, 2026-12-18): the per-minute rate
 * and the parallel jobs of the background Reanalyse queue (a selection's Reanalyse, the re-analysis
 * after an AI team move, the tracking-page and token-limit catch-ups — NOT a one-thread Reanalyse,
 * which runs at once) and of the team pick for mail held in Needs routing. Today's fixed values are
 * the defaults; an older backend shows none.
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
  reanalyseParallelJobs: { value: 2, source: 'default' as const, min: 1, max: 10 },
  heldPickParallelJobs: { value: 3, source: 'default' as const, min: 1, max: 10 },
};
const reanalyseParallel = () => screen.getByLabelText(/Reanalyse: parallel jobs/);
const heldPickParallel = () => screen.getByLabelText(/Team pick for held mail: parallel jobs/);
const reanalyse = () => screen.getByLabelText(/Reanalyse: threads per minute/);
const heldPick = () => screen.getByLabelText(/Team pick for held mail: per minute/);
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

  it('parallel jobs are shown at their defaults and a change is saved alone', async () => {
    wrap(<IngestionCard ingestion={normalizeIngestion({ ...BUDGET, ...AI }) ?? undefined} />);
    expect(reanalyseParallel()).toHaveValue(2);
    expect(heldPickParallel()).toHaveValue(3);
    fireEvent.change(reanalyseParallel(), { target: { value: '6' } });
    fireEvent.click(save());
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0].body).toEqual({ reanalyseParallelJobs: 6 });
  });

  it('a parallel-jobs value outside 1-10 is refused, nothing is sent', () => {
    wrap(<IngestionCard ingestion={normalizeIngestion({ ...BUDGET, ...AI }) ?? undefined} />);
    fireEvent.change(heldPickParallel(), { target: { value: '11' } });
    expect(save()).toBeInactive();
    fireEvent.click(save());
    expect(puts).toHaveLength(0);
  });

  it('the hints say what the Reanalyse queue really carries and that the real speed is min(rate, parallel jobs × AI speed)', () => {
    wrap(<IngestionCard ingestion={normalizeIngestion({ ...BUDGET, ...AI }) ?? undefined} />);
    const rateHint = screen.getByText(/background Reanalyse queue/);
    // A one-thread Reanalyse runs at once (its own endpoint), never through this queue.
    expect(rateHint.textContent).toMatch(
      /Reanalyse of one thread runs at once and is not counted here/
    );
    expect(rateHint.textContent).not.toMatch(/for a Reanalyse of one thread or/);
    expect(rateHint.textContent).toMatch(/after an AI team move/);
    expect(rateHint.textContent).toMatch(/tracking page/);
    expect(rateHint.textContent).toMatch(/AI token limit/);
    expect(
      screen.getAllByText(/Real speed = the lower of this rate and parallel jobs/)
    ).toHaveLength(2);
    expect(screen.getByText(/cannot pass about 20 threads per minute/)).toBeInTheDocument();
  });
});
