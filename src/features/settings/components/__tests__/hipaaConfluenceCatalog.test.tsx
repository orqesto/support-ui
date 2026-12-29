import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { useHipaaModeStore } from '@/stores/hipaaModeStore';

vi.mock('@/features/kb', () => ({
  ConfluenceCatalogSection: () => <p>confluence catalog</p>,
  KbAutoActionsPanel: () => null,
  KnowledgeMarketsSection: () => null,
  useAutoActionsAvailable: () => true,
}));
vi.mock('@/lib/api-client', () => ({
  apiClient: { get: () => Promise.resolve({ data: { data: { plan: { features: {} } } } }) },
}));
vi.mock('@/hooks/useBackendVersion', () => ({ useBackendVersion: () => ({ data: undefined }) }));
vi.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({
    isOrgAdmin: true,
    hasPermission: () => true,
    hasAnyPermission: () => true,
  }),
}));
vi.mock('../DocumentationSettings', () => ({ DocumentationSettings: () => <p>documents</p> }));
const { AIConfigSettings } = await import('../AIConfigSettings');

afterEach(() => useHipaaModeStore.setState({ hipaaMode: false, settled: false }));

describe('Settings > AI > Documentation: the Confluence catalog', () => {
  it.each([true, false])('HIPAA mode %s', async (on) => {
    useHipaaModeStore.setState({ hipaaMode: on, settled: true });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <AIConfigSettings section="documentation" />
        </MemoryRouter>
      </QueryClientProvider>
    );
    expect(await screen.findByText('documents')).toBeInTheDocument();
    expect(screen.queryByText('confluence catalog') === null).toBe(on);
    expect(screen.queryByText('Confluence: Off in HIPAA mode') !== null).toBe(on);
  });
});
