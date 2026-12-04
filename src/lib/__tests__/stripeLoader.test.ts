import { beforeEach, describe, expect, it, vi } from 'vitest';

const imported = vi.fn();
const loadStripe = vi.fn(() => Promise.resolve('stripe'));
vi.mock('@stripe/stripe-js', () => {
  imported();
  return { loadStripe };
});

beforeEach(() => {
  vi.resetModules();
  imported.mockClear();
  loadStripe.mockClear();
});
const setUp = async () => {
  const { useHipaaModeStore } = await import('@/stores/hipaaModeStore');
  const loader = await import('../stripeLoader');
  return { settle: (on: boolean) => useHipaaModeStore.setState({ hipaaMode: on, settled: true }), loader };
};
const tick = () => new Promise((resolve) => setTimeout(resolve, 20));

// Importing the package is what contacts js.stripe.com.
describe('Stripe', () => {
  it('off: loads by itself as soon as the server has answered', async () => {
    const { settle } = await setUp();
    await tick();
    expect(imported).not.toHaveBeenCalled();
    settle(false);
    await vi.waitFor(() => expect(imported).toHaveBeenCalledTimes(1));
  });
  it('on: is never imported, not even when a payment form asks', async () => {
    const { settle, loader } = await setUp();
    settle(true);
    expect(await loader.loadStripe('pk')).toBeNull();
    await tick();
    expect(imported).not.toHaveBeenCalled();
    expect(loadStripe).not.toHaveBeenCalled();
  });
  it('off: the payment form gets Stripe with its key', async () => {
    const { settle, loader } = await setUp();
    settle(false);
    expect(await loader.loadStripe('pk')).toBe('stripe');
    expect(loadStripe).toHaveBeenCalledWith('pk');
  });
});
