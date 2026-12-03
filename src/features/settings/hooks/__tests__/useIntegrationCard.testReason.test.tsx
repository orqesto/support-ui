import { describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';

const test = vi.hoisted(() => vi.fn<() => Promise<unknown>>());
vi.mock('@/services/integrations.service', () => ({ integrationsService: { test } }));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
import { useIntegrationCard } from '../useIntegrationCard';

const run = async (code?: string) => {
  test.mockRejectedValue(Object.assign(new Error('masked'), { status: 409, data: { code } }));
  const onShowAlert = vi.fn();
  const { result } = renderHook(() =>
    useIntegrationCard({
      integrationType: 'email',
      defaultConfig: {},
      onRefresh: () => Promise.resolve(),
      onShowAlert,
    } as never)
  );
  await act(() => result.current.testConnection(5, 'Help'));
  return (onShowAlert.mock.calls[0][0] as { description: string }).description;
};

describe('why a connection test failed', () => {
  it.each([
    ['MICROSOFT_SIGN_IN_AGAIN', /sign-in of this mailbox has ended/],
    ['MICROSOFT_TEMPORARY', /not answering right now/],
    ['MICROSOFT_IMAP_OFF', /switch on IMAP/],
  ])('%s has its own text', async (code, text) => {
    expect(await run(code)).toMatch(text);
  });

  it('any other failure reads as before', async () => {
    expect(await run()).toBe('Failed to test Help connection');
    expect(await run('OTHER')).toBe('Failed to test Help connection');
  });
});
