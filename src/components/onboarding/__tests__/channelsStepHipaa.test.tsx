import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider } from '@/contexts/ThemeContext';
import { useHipaaModeStore } from '@/stores/hipaaModeStore';

vi.mock('@/services/integrations.service', () => ({
  integrationsService: { getAll: () => Promise.resolve({ success: true, data: [] }) },
}));
vi.mock('@/features/settings/hooks/useGmailOAuthAvailability', () => ({
  useGmailOAuthAvailability: () => true,
}));
const { ChannelsStep } = await import('../steps/ChannelsStep');
afterEach(() => useHipaaModeStore.setState({ hipaaMode: false, settled: false }));

describe('onboarding: channels', () => {
  it.each([true, false])('HIPAA mode %s', async (on) => {
    useHipaaModeStore.setState({ hipaaMode: on, settled: true });
    render(
      <ThemeProvider>
        <ChannelsStep onConnectedChange={vi.fn()} />
      </ThemeProvider>
    );
    await waitFor(() => expect(screen.queryByText('Loading…')).toBeNull());
    const gmail = screen.getByRole('button', { name: /Gmail/ });
    if (on) expect(gmail).toHaveTextContent('Off in HIPAA mode');
    else expect(screen.queryByText(/Off in HIPAA mode/)).toBeNull();
  });
});
