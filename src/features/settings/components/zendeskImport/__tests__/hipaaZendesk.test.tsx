import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useHipaaModeStore } from '@/stores/hipaaModeStore';

vi.mock('@/lib/api-client', () => ({
  apiClient: { get: () => Promise.resolve({ data: { success: true, data: [] } }) },
}));
const { ZendeskImportSettings } = await import('../ZendeskImportSettings');
afterEach(() => useHipaaModeStore.setState({ hipaaMode: false, settled: false }));

describe.each([true, false])('Zendesk import, HIPAA mode %s', (on) => {
  it('offers an upload only when the mode is off', async () => {
    useHipaaModeStore.setState({ hipaaMode: on, settled: true });
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <ZendeskImportSettings />
        </MemoryRouter>
      </QueryClientProvider>
    );
    await waitFor(() => expect(screen.queryAllByText(/Off in HIPAA mode/).length > 0).toBe(on));
    await waitFor(() => expect(container.querySelector('input[type="file"]') === null).toBe(on));
  });
});
