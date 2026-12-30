/**
 * Keyword rules, "After the reply" → "Keep with the team" (keep_open): the reply is sent and the
 * thread stays in Needs us. The real section and service over a fake apiClient. Invented data.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { chooseOption } from '@/test/chooseOption';

const api = vi.hoisted(() => ({
  rules: [] as Record<string, unknown>[],
  posts: [] as unknown[],
  patches: [] as { body: unknown }[],
}));
vi.mock('@/lib/api-client', () => ({
  apiClient: {
    get: (url: string) =>
      Promise.resolve({
        data: {
          success: true,
          data:
            url === '/api/ai/providers'
              ? { enabled: [{ provider: 'openai' }], available: [], platform: { active: false } }
              : api.rules,
        },
      }),
    post: (_url: string, body: Record<string, unknown>) => {
      api.posts.push(body);
      return Promise.resolve({ data: { success: true, data: { id: 99, enabled: true, ...body } } });
    },
    patch: (_url: string, body: Record<string, unknown>) => {
      api.patches.push({ body });
      return Promise.resolve({ data: { success: true, data: { ...api.rules[0], ...body } } });
    },
  },
}));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), info: vi.fn() } }));
vi.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({ hasPermission: () => true }),
}));

const { AutoReplyRulesSection } = await import('../AutoReplyRulesSection');

const refundRule = {
  id: 1,
  name: 'Refunds',
  keywords: ['refund'],
  replyText: 'Our refund policy: example.com/refunds',
  enabled: true,
};
beforeEach(() => {
  api.rules = [];
  api.posts = [];
  api.patches = [];
});
afterEach(cleanup);

const renderSection = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <AutoReplyRulesSection canManage autoReplyEnabled onShowAlert={() => undefined} />
      </MemoryRouter>
    </QueryClientProvider>
  );
const openNewRule = async () => {
  await screen.findByText(/No keyword rules yet/);
  fireEvent.click(screen.getByRole('button', { name: /add rule/i }));
};
const saveButton = () => screen.getByRole('button', { name: /save rule|add rule/i });
const afterReplySelect = () => screen.getByLabelText('After the reply');
const fillNewRule = () => {
  fireEvent.change(screen.getByLabelText('Keywords', { selector: 'input' }), {
    target: { value: 'refund' },
  });
  fireEvent.change(screen.getByLabelText('Reply text'), { target: { value: 'See example.com' } });
};

describe('Keyword rules: Keep with the team', () => {
  it('choosing "Keep with the team" says the thread stays in Needs us and sends keep_open', async () => {
    renderSection();
    await openNewRule();
    fillNewRule();
    await chooseOption(afterReplySelect(), 'Keep with the team');
    expect(screen.getByText(/stays open in Needs us, so a teammate still answers it/)).toBeTruthy();
    fireEvent.click(saveButton());
    await waitFor(() => expect(api.posts).toHaveLength(1));
    expect(api.posts[0]).toMatchObject({ afterReply: 'keep_open' });
  });

  it('a rule kept with the team is tagged, and an edit of its text keeps the choice', async () => {
    api.rules = [{ ...refundRule, afterReply: 'keep_open' }];
    renderSection();
    const list = await screen.findByRole('list', { name: 'Keyword rules' });
    expect(within(list).getByText('Stays with team')).toBeInTheDocument();
    expect(within(list).queryByText('Waits for customer')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /edit rule refunds/i }));
    const form = screen.getByTestId('auto-reply-rule-form');
    expect(within(form).getByText('Keep with the team')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Reply text'), { target: { value: 'New text' } });
    fireEvent.click(saveButton());
    await waitFor(() => expect(api.patches).toHaveLength(1));
    expect(api.patches[0].body).not.toHaveProperty('afterReply');
  });
});
