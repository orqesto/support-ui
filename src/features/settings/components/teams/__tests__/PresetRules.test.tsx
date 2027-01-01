/**
 * The rules a preset would copy, listed before it is applied. The list is asked for only when
 * the admin opens it, names every rule by family, and marks the ones written for the whole
 * workspace.
 */
import { vi, describe, it, expect, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PresetView } from '../../../services/teamBuilder.service';

const svc = vi.hoisted(() => ({ previewPreset: vi.fn() }));
vi.mock('../../../services/teamBuilder.service', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  teamBuilderService: svc,
}));

import { PresetRules } from '../PresetRules';

const PRESET: PresetView = {
  scope: 'platform',
  id: 3,
  key: 'builtin:billing',
  name: 'Billing',
  description: 'Invoices and payments',
  roles: [],
  itemCount: 3,
  flowCounts: { spam: 2, auto_reply: 1 },
  source: 'builtin',
  retiredCount: 0,
};
const rule = (name: string, flow: string, workspaceWide = false) => ({
  flow,
  name,
  description: `${name} description`,
  preview: `${name} example`,
  workspaceWide,
});

const show = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <PresetRules preset={PRESET} />
    </QueryClientProvider>
  );
};
const open = () => fireEvent.click(screen.getByRole('button', { name: 'Show the rules' }));

// Braces: a function RETURNED from beforeEach is run as its cleanup, and mockReset returns the mock.
beforeEach(() => {
  svc.previewPreset.mockReset();
});
afterEach(cleanup);

describe('PresetRules', () => {
  it('asks for the rules only when opened, then lists them by family', async () => {
    svc.previewPreset.mockResolvedValue({
      items: [rule('Lottery win', 'spam'), rule('Fake invoice', 'spam')],
      retired: 0,
      missing: 0,
    });
    show();
    expect(svc.previewPreset).not.toHaveBeenCalled();
    open();
    expect(await screen.findByText('Lottery win')).toBeTruthy();
    expect(svc.previewPreset).toHaveBeenCalledWith({ scope: 'platform', id: 3 });
    expect(screen.getByText('Fake invoice')).toBeTruthy();
    expect(screen.getByText('Lottery win example')).toBeTruthy();
    expect(screen.getByText(/\(2\)$/)).toBeTruthy();
    // CONTROL: nothing here is workspace-wide, so nothing says so.
    expect(screen.queryByText('Whole workspace')).toBeNull();
    expect(screen.queryByText(/left out/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Hide the rules' }));
    expect(screen.queryByText('Lottery win')).toBeNull();
  });

  it('marks a rule written for the whole workspace and explains the mark', async () => {
    svc.previewPreset.mockResolvedValue({
      items: [rule('Lottery win', 'spam'), rule('Out of office', 'auto_reply', true)],
      retired: 0,
      missing: 0,
    });
    show();
    open();
    expect(await screen.findByText('Out of office')).toBeTruthy();
    expect(screen.getAllByText('Whole workspace')).toHaveLength(1);
    expect(screen.getByText(/apply to every team, not only this one/)).toBeTruthy();
  });

  it('says how many rules an apply leaves out', async () => {
    svc.previewPreset.mockResolvedValue({
      items: [rule('Lottery win', 'spam')],
      retired: 1,
      missing: 1,
    });
    show();
    open();
    expect(await screen.findByText(/2 rules are left out/)).toBeTruthy();
  });

  it('says so when the preset has no rules', async () => {
    svc.previewPreset.mockResolvedValue({ items: [], retired: 0, missing: 0 });
    show();
    open();
    expect(await screen.findByText('This preset has no rules.')).toBeTruthy();
  });

  it.each([
    [404, 'The list of rules is not available yet.'],
    [500, 'The rules could not be listed.'],
  ])('a %i answer reads as: %s', async (status, text) => {
    // 404 = a backend without the preview yet; the apply itself still works.
    svc.previewPreset.mockRejectedValue(Object.assign(new Error('refused'), { status }));
    show();
    open();
    expect(await screen.findByText(text)).toBeTruthy();
  });
});
