/** Tickets list: "Sync to Jira" is offered only with HIPAA mode off. Invented data. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useHipaaModeStore } from '@/stores/hipaaModeStore';

vi.mock('@/components/layout/Layout', () => ({
  Layout: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('@/lib/socketManager', () => ({
  getSocket: vi.fn(),
  releaseSocket: vi.fn(),
  subscribeToEvent: vi.fn(),
  unsubscribeFromEvent: vi.fn(),
}));
vi.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({
    hasPermission: () => true,
    hasAnyPermission: () => true,
    isGlobalAdmin: false,
    isOrgAdmin: true,
  }),
}));
vi.mock('@/services/integrations.service', () => ({
  integrationsService: {
    getAll: () =>
      Promise.resolve({
        success: true,
        data: [{ id: 2, type: 'jira', name: 'Jira one', enabled: true, config: {} }],
      }),
  },
}));
vi.mock('@/lib/api-client', () => {
  const answer = () => Promise.resolve({ data: { success: true, data: [] } });
  return {
    apiClient: { get: answer, post: answer, put: answer, patch: answer, delete: answer },
    ensureFreshSession: () => Promise.resolve(true),
  };
});
vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => false }));
const { TicketsPage } = await import('../TicketsPage');
const { ThemeProvider } = await import('@/contexts/ThemeContext');

afterEach(() => useHipaaModeStore.setState({ hipaaMode: false, settled: false }));

describe('Tickets list', () => {
  it('on: not offered; off again on the same page: offered (the saved Jira had been read)', async () => {
    useHipaaModeStore.setState({ hipaaMode: true, settled: true });
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <ThemeProvider>
          <MemoryRouter>
            <TicketsPage />
          </MemoryRouter>
        </ThemeProvider>
      </QueryClientProvider>
    );
    await screen.findByText('Tickets', { selector: 'h1' });
    await new Promise((resolve) => setTimeout(resolve, 50));
    const offered = screen.queryByRole('button', { name: /Sync to Jira/ });
    useHipaaModeStore.setState({ hipaaMode: false, settled: true });
    expect(offered).toBeNull();
    expect(await screen.findByRole('button', { name: /Sync to Jira/ })).toBeInTheDocument();
  });
});
