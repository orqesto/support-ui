import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { useHipaaModeStore } from '@/stores/hipaaModeStore';

const answer = {
  mode: 'managed',
  source: 'platform',
  hostMasked: null,
  provenance: null,
  region: null,
  status: 'active',
  schemaVersion: null,
  verifiedAt: null,
  provisionedAt: null,
  sharedRetentionUntil: null,
  updatedAt: '2026-01-01T00:00:00.000Z',
  move: null,
};
vi.mock('@/lib/api-client', () => ({
  apiClient: { get: () => Promise.resolve({ data: { success: true, data: answer } }) },
}));
vi.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({ hasPermission: () => true }),
}));
const { DatabaseConfigCard } = await import('../DatabaseConfigCard');
afterEach(() => useHipaaModeStore.setState({ hipaaMode: false, settled: false }));

describe.each([true, false])('own database, HIPAA mode %s', (on) => {
  it('is offered only when the mode is off', async () => {
    useHipaaModeStore.setState({ hipaaMode: on, settled: true });
    render(<DatabaseConfigCard />);
    await screen.findByText(/managed database/);
    expect(screen.queryByRole('button', { name: /bring your own postgres/i }) === null).toBe(on);
    expect(screen.queryByText(/Off in HIPAA mode/) !== null).toBe(on);
  });
});
