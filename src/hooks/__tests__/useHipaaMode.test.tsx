import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const get = vi.fn();
vi.mock('@/lib/api-client', () => ({ apiClient: { get: (url: string) => get(url) as unknown } }));

const { useHipaaMode, HipaaModeReader } = await import('../useHipaaMode');
const { useBackendVersion } = await import('../useBackendVersion');
const { useHipaaModeStore } = await import('@/stores/hipaaModeStore');

const Probe = () => {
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
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retryDelay: 1 } } })}
    >
      <HipaaModeReader />
      <Probe />
    </QueryClientProvider>
  );
const answer = (hipaaMode: unknown) => ({
  data: {
    success: true,
    version: '1',
    deployment: { billingEnabled: true, ...(hipaaMode === undefined ? {} : { hipaaMode }) },
  },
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
    await waitFor(() =>
      expect(screen.getByTestId('probe').textContent).toContain(expected.split(' ')[0])
    );
    expect(screen.getByTestId('probe').textContent).toContain(expected.split(' ')[2]);
  });

  it('a failing health call settles as off', async () => {
    get.mockRejectedValue(new Error('down'));
    renderProbe();
    expect(useHipaaModeStore.getState().settled).toBe(false);
    await waitFor(() => expect(useHipaaModeStore.getState().settled).toBe(true));
    expect(useHipaaModeStore.getState().hipaaMode).toBe(false);
  });

  describe('the cache is cleared (another user or workspace)', () => {
    /** Each version call waits here until the test answers it. */
    let calls: { resolve: (value: unknown) => void; reject: (error: Error) => void }[] = [];
    const client = () => new QueryClient({ defaultOptions: { queries: { retryDelay: 1 } } });
    const mount = (queryClient: QueryClient) =>
      render(
        <QueryClientProvider client={queryClient}>
          <HipaaModeReader />
        </QueryClientProvider>
      );
    const wait = (ms = 30) => act(() => new Promise((done) => setTimeout(done, ms)));
    const state = () => useHipaaModeStore.getState();
    beforeEach(() => {
      calls = [];
      get.mockImplementation(
        () => new Promise((resolve, reject) => calls.push({ resolve, reject }))
      );
    });
    const reply = async (value: unknown) => {
      const waiting = calls.splice(0);
      waiting.forEach((call) => call.resolve(answer(value)));
      await wait();
    };
    const fail = async () => {
      const waiting = calls.splice(0);
      waiting.forEach((call) => call.reject(new Error('down')));
      await wait();
    };

    it.each([true, false])('during the first call: the answer %s is still read', async (on) => {
      const queryClient = client();
      mount(queryClient);
      await wait();
      act(() => queryClient.clear());
      await wait();
      expect(state()).toEqual({ hipaaMode: false, settled: false });
      await reply(on);
      expect(state()).toEqual({ hipaaMode: on, settled: true });
    });

    it('during the first call, and then every call fails: settles as off', async () => {
      const queryClient = client();
      mount(queryClient);
      await wait();
      act(() => queryClient.clear());
      await wait();
      await fail();
      await fail(); // the one retry
      expect(state()).toEqual({ hipaaMode: false, settled: true });
    });

    it.each([true, false])('after the answer %s: it stays, also through failures', async (on) => {
      const queryClient = client();
      const { rerender } = mount(queryClient);
      await wait();
      await reply(on);
      const kept = { hipaaMode: on, settled: true };
      act(() => queryClient.clear());
      expect(state()).toEqual(kept);
      rerender(
        <QueryClientProvider client={queryClient}>
          <HipaaModeReader />
        </QueryClientProvider>
      );
      await wait();
      expect(state()).toEqual(kept);
      await fail();
      await fail();
      expect(state()).toEqual(kept);
      act(() => queryClient.clear());
      await wait(3_100); // the longest a screen waits for an answer
      expect(state()).toEqual(kept);
    });

    it('a later answer is followed', async () => {
      const queryClient = client();
      mount(queryClient);
      await wait();
      await reply(false);
      act(() => queryClient.clear());
      await wait();
      await reply(true);
      expect(state()).toEqual({ hipaaMode: true, settled: true });
    });

    it.each([
      ['off', false],
      ['nothing about it', undefined],
    ])(
      'on stays on until the page is loaded again, also when a later answer says %s',
      async (_name, later) => {
        const queryClient = client();
        mount(queryClient);
        await wait();
        await reply(true);
        act(() => queryClient.clear());
        await wait();
        await reply(later);
        expect(state()).toEqual({ hipaaMode: true, settled: true });
      }
    );

    it('again and again: one call each, no loop, and none after it is gone', async () => {
      const queryClient = client();
      const { unmount } = mount(queryClient);
      await wait();
      expect(get).toHaveBeenCalledTimes(1);
      for (let time = 1; time <= 3; time += 1) {
        act(() => queryClient.clear());
        await wait();
        expect(get).toHaveBeenCalledTimes(1 + time);
      }
      await reply(true);
      expect(state()).toEqual({ hipaaMode: true, settled: true });
      // Another query that is dropped is none of its business.
      await queryClient.prefetchQuery({ queryKey: ['other'], queryFn: () => 1 });
      act(() => queryClient.removeQueries({ queryKey: ['other'] }));
      await wait();
      expect(get).toHaveBeenCalledTimes(4);
      unmount();
      act(() => queryClient.clear());
      await wait();
      expect(get).toHaveBeenCalledTimes(4);
    });
  });
});
