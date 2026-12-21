/**
 * Where the bulk Reanalyse panel sits. It was `position: fixed` at the window's left edge, so on
 * desktop the open sidebar was drawn over it and it covered the left end of the bulk action bar.
 * Now it is stacked ABOVE the bar in one sticky dock at the bottom of the thread list: beside the
 * sidebar at any sidebar width, never on top of the bar. jsdom has no layout, so this proves the
 * structure (no fixed position, one dock, panel before bar); the browser check proves the pixels.
 * Invented data.
 */
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ReanalyseProgressState } from '../../../hooks/useReanalyseProgress';

let progressState: ReanalyseProgressState;
vi.mock('../../../hooks/useReanalyseProgress', () => ({
  useReanalyseProgress: () => progressState,
}));
vi.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({ hasPermission: () => true }),
}));

const { ReanalyseProgressPanel } = await import('../ReanalyseProgressPanel');
const { BulkDock } = await import('../BulkDock');

const running = (): ReanalyseProgressState => ({
  active: true,
  progress: { total: 3, done: 1, pending: 2, gone: 0, ratePerMinute: 10 },
  samples: [],
  failed: false,
  dismiss: vi.fn(),
});
const idle = (): ReanalyseProgressState => ({ ...running(), active: false, progress: null });

const dock = (selectedCount: number) =>
  render(
    <BulkDock
      selectedCount={selectedCount}
      previews={{}}
      loading={false}
      onPick={vi.fn()}
      onClear={vi.fn()}
    />
  );

describe('Reanalyse panel placement', () => {
  it('is not fixed to the window, where the sidebar was drawn over it', () => {
    render(<ReanalyseProgressPanel state={running()} />);
    const panel = screen.getByTestId('reanalyse-progress');
    expect(panel.className).not.toMatch(/(^|\s)fixed(\s|$)/);
    expect(panel.className).not.toMatch(/(^|\s)left-\d/);
    // Compact card (p-3, not the default p-4) to keep the dock's height small.
    expect(panel.className).toMatch(/(^|\s)p-3(\s|$)/);
    expect(panel.className).not.toMatch(/(^|\s)p-4(\s|$)/);
  });

  it('stacks above the bulk bar in one sticky dock while both are shown', () => {
    progressState = running();
    dock(2);
    const dockEl = screen.getByTestId('bulk-dock');
    expect(dockEl.className).toMatch(/(^|\s)sticky(\s|$)/);
    expect(dockEl.className).toMatch(/(^|\s)bottom-0(\s|$)/);
    // The page surface, so list rows do not show beside or above the panel.
    expect(dockEl.className).toMatch(/(^|\s)bg-background(\s|$)/);
    const panel = within(dockEl).getByTestId('reanalyse-progress');
    const bar = within(dockEl).getByRole('region', { name: 'Bulk actions' });
    // Panel first, bar last: the panel sits on top of the bar, not over it.
    expect(panel.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(bar).getByText('2 selected')).toBeInTheDocument();
  });

  it('keeps the panel in the dock after the selection is cleared', () => {
    progressState = running();
    dock(0);
    const dockEl = screen.getByTestId('bulk-dock');
    expect(within(dockEl).getByTestId('reanalyse-progress')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Bulk actions' })).toBeNull();
  });

  it('renders nothing when there is no run and no selection', () => {
    progressState = idle();
    const { container } = dock(0);
    expect(container).toBeEmptyDOMElement();
  });
});
