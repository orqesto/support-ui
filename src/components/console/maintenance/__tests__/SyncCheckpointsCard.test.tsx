/**
 * Console → Maintenance, Sync checkpoints: clearing is a repair. The backend refuses it while
 * "Repairs allowed" is off, so the button is off then and the card says why (2026-12-30).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';

const clear = vi.hoisted(() => ({ mutateAsync: vi.fn() }));
const stored = vi.hoisted(() => ({ rows: [{ id: 1 }, { id: 2 }] as unknown[] }));
vi.mock('@/hooks/usePlatformAdmin', () => ({
  usePlatformSyncCheckpoints: () => ({ isLoading: false, data: stored.rows }),
  useClearSyncCheckpoints: () => clear,
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { SyncCheckpointsCard } from '../SyncCheckpointsCard';

afterEach(() => {
  cleanup();
  clear.mutateAsync.mockReset();
  stored.rows = [{ id: 1 }, { id: 2 }];
});

describe('Sync checkpoints: Clear all follows "Repairs allowed"', () => {
  it('repairs switched off: the button is off and the card says why', () => {
    render(<SyncCheckpointsCard repairsAllowed={false} />);
    const button = screen.getByRole('button', { name: 'Clear all' });
    expect(button).toBeInactive();
    fireEvent.click(button);
    expect(screen.queryByText('Clear all sync checkpoints?')).not.toBeInTheDocument();
    expect(screen.getByTestId('clear-checkpoints-held')).toHaveTextContent(
      'Repairs are switched off'
    );
  });

  it('control: repairs allowed, the button opens the confirmation and no note is shown', () => {
    render(<SyncCheckpointsCard repairsAllowed />);
    const button = screen.getByRole('button', { name: 'Clear all' });
    expect(button).not.toBeInactive();
    expect(screen.queryByTestId('clear-checkpoints-held')).not.toBeInTheDocument();
    fireEvent.click(button);
    expect(screen.getByText('Clear all sync checkpoints?')).toBeInTheDocument();
  });

  it('control: nothing stored keeps the button off even with repairs allowed', () => {
    stored.rows = [];
    render(<SyncCheckpointsCard repairsAllowed />);
    expect(screen.getByRole('button', { name: 'Clear all' })).toBeInactive();
  });
});
