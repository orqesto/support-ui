import { describe, it, expect, vi } from 'vitest';

const post = vi.fn<(...args: unknown[]) => Promise<unknown>>();
vi.mock('@/lib/api-client', () => ({
  apiClient: { post: (...args: unknown[]) => post(...args) },
}));

const { integrationsService } = await import('../integrations.service');

/** The server answers a failed test with 200 `{ success: false, message }`; the cards show `message`. */
describe('integrationsService.test — the reason of a failed test', () => {
  it('⛔ hands the reason to the cards', async () => {
    const reason = 'Confluence auth failed. Check the email + API token';
    post.mockResolvedValue({ data: { success: false, message: reason } });
    const response = await integrationsService.test(1, 'confluence');
    expect(response.success).toBe(false);
    expect(response.message).toBe(reason);
  });

  it('CONTROL: a passed test stays a success', async () => {
    post.mockResolvedValue({ data: { success: true, message: 'ok' } });
    expect((await integrationsService.test(1, 'confluence')).success).toBe(true);
  });
});
