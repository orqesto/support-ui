import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const get = vi.fn();
vi.mock('@/lib/api-client', () => ({ apiClient: { get: (url: string) => get(url) as unknown } }));

const { useHipaaMode, useSettleHipaaMode } = await import('../useHipaaMode');
const { useBackendVersion } = await import('../useBackendVersion');
const { useHipaaModeStore } = await import('@/stores/hipaaModeStore');

const Probe = () => {
  useSettleHipaaMode();
  const version = useBackendVersion();
  const on = useHipaaMode();
  return (
    <p data-testid="probe">
      {`${on ? 'on' : 'off'} ${useHipaaModeStore.getState().settled ? 'settled' : 'waiting'} billing:${version.data?.billingEnabled ?? 'unknown'}`}
    </p>
  );
};
const renderProbe = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retryDelay: 1 } } })}>
      <Probe />
    </QueryClientProvider>
  );
const answer = (hipaaMode: unknown) => ({
  data: { success: true, version: '1', deployment: { billingEnabled: true, ...(hipaaMode === undefined ? {} : { hipaaMode }) } },
});

beforeEach(() => {
  get.mockReset();
  useHipaaModeStore.setState({ hipaaMode: false, settled: false });
});

describe('HIPAA mode from the version answer', () => {
  it.each([
    [true, 'on settled billing:false'],
    [false, 'off settled billing:true'],
    [undefined, 'off settled billing:true'],
    ['true', 'off settled billing:true'],
    [1, 'off settled billing:true'],
  ])('deployment.hipaaMode = %s reads as "%s"', async (value, expected) => {
    get.mockResolvedValue(answer(value));
    renderProbe();
    await waitFor(() => expect(useHipaaModeStore.getState().settled).toBe(true));
    await waitFor(() => expect(screen.getByTestId('probe').textContent).toContain(expected.split(' ')[0]));
    expect(screen.getByTestId('probe').textContent).toContain(expected.split(' ')[2]);
  });

  it('a failing health call settles as off', async () => {
    get.mockRejectedValue(new Error('down'));
    renderProbe();
    expect(useHipaaModeStore.getState().settled).toBe(false);
    await waitFor(() => expect(useHipaaModeStore.getState().settled).toBe(true));
    expect(useHipaaModeStore.getState().hipaaMode).toBe(false);
  });
});
