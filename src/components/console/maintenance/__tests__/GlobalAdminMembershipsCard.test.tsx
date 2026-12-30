/**
 * Console → Users, Global-admin memberships: a scan with many rows scrolls inside the card. The
 * card sits under the Directory table, which takes the rest of the page's height; a list that
 * grew with its rows squeezed the table away (2026-12-30).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';

const service = vi.hoisted(() => ({
  listGlobalAdminMemberships: vi.fn(),
  cleanupGlobalAdminMemberships: vi.fn(),
}));
vi.mock('@/services/system.service', () => ({ default: service }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { GlobalAdminMembershipsCard } from '../GlobalAdminMembershipsCard';

afterEach(cleanup);

describe('Global-admin memberships: a long scan', () => {
  it('every row is in a list with a height limit that scrolls', async () => {
    const memberships = Array.from({ length: 60 }, (_unused, index) => ({
      membershipId: index + 1,
      userEmail: `admin${index + 1}@platform.example`,
      organizationName: `Workspace ${index + 1}`,
      active: true,
    }));
    service.listGlobalAdminMemberships.mockResolvedValue({ data: { memberships } });
    render(<GlobalAdminMembershipsCard />);
    fireEvent.click(screen.getByRole('button', { name: 'Scan' }));

    const list = await screen.findByTestId('stray-memberships');
    expect(list.querySelectorAll('li')).toHaveLength(60);
    expect(list.className).toMatch(/\bmax-h-/);
    expect(list.className).toMatch(/\boverflow-y-auto\b/);
    // The count is on the button, so a list that scrolls hides no number.
    expect(screen.getByRole('button', { name: 'Remove 60 memberships' })).toBeInTheDocument();
  });
});
