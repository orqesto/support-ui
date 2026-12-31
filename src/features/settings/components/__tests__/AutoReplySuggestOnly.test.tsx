/**
 * Keyword auto-reply rules: each rule sends its reply or only suggests it (owner 2026-12-29) — the
 * form, the save payload, the list badge, and an older backend, where the choice must NOT show (it
 * would drop the field and the rule would email customers). Runs the real service. Invented data.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';

const api = vi.hoisted(() => ({
  rules: [] as Record<string, unknown>[],
  /** What the list answers beside its rows; an older backend sends no flag. */
  meta: {} as Record<string, unknown>,
  posts: [] as unknown[],
  patches: [] as { url: string; body: unknown }[],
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
          ...(url.endsWith('/rules') ? api.meta : {}),
        },
      }),
    post: (_url: string, body: Record<string, unknown>) => {
      api.posts.push(body);
      return Promise.resolve({ data: { success: true, data: { id: 99, enabled: true, ...body } } });
    },
    patch: (url: string, body: Record<string, unknown>) => {
      api.patches.push({ url, body });
      const id = Number(url.split('/').pop());
      const current = api.rules.find((rule) => rule['id'] === id) ?? {};
      return Promise.resolve({ data: { success: true, data: { ...current, ...body, id } } });
    },
    delete: () => Promise.resolve({ data: { success: true } }),
  },
}));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), info: vi.fn() } }));
vi.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({ hasPermission: () => true }),
}));

const { AutoReplyRulesSection } = await import('../AutoReplyRulesSection');
const { chooseOption } = await import('@/test/chooseOption');

const refundRule = {
  id: 1,
  name: 'Refunds',
  keywords: ['refund', 'money back'],
  replyText: 'Our refund policy: example.com/refunds',
  enabled: true,
};

beforeEach(() => {
  api.rules = [];
  api.meta = { suggestOnlySupported: true };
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

const saveButton = () =>
  within(screen.getByTestId('auto-reply-rule-form')).getByRole('button', {
    name: /add rule|save rule/i,
  });

const DELIVERY = 'When this rule matches';
const fillNewRule = () => {
  fireEvent.change(screen.getByLabelText('Keywords', { selector: 'input' }), {
    target: { value: 'refund' },
  });
  fireEvent.change(screen.getByLabelText('Reply text'), { target: { value: 'See example.com' } });
};

describe('Keyword rules: send, or only suggest', () => {
  it('a new rule sends by default and says so in the request', async () => {
    renderSection();
    await openNewRule();
    expect(screen.getByText(/emailed to the customer once it passes every check/)).toBeTruthy();
    fillNewRule();
    fireEvent.click(saveButton());
    await waitFor(() => expect(api.posts).toHaveLength(1));
    expect(api.posts[0]).toMatchObject({ suggestOnly: false });
  });

  it('set to suggest, it says the rule never emails, and the save carries it', async () => {
    renderSection();
    await openNewRule();
    fillNewRule();
    await chooseOption(screen.getByLabelText(DELIVERY), 'Only suggest the reply');
    expect(screen.getByText(/never emails the customer on its own/)).toBeTruthy();
    // "The reply is sent and the thread is resolved" would contradict the choice above it.
    expect(screen.getByText(/Used only when this rule sends its reply/)).toBeTruthy();
    expect(screen.queryByText('The reply is sent and the thread is resolved.')).toBeNull();
    fireEvent.click(saveButton());
    await waitFor(() => expect(api.posts).toHaveLength(1));
    expect(api.posts[0]).toMatchObject({ suggestOnly: true });
    expect(await screen.findByText('Suggests only')).toBeTruthy();
  });

  it('an edit sends it only when changed', async () => {
    api.rules = [{ ...refundRule, suggestOnly: true }];
    renderSection();
    fireEvent.click(await screen.findByRole('button', { name: /edit rule refunds/i }));
    fireEvent.change(screen.getByLabelText('Reply text'), { target: { value: 'New text' } });
    fireEvent.click(saveButton());
    await waitFor(() => expect(api.patches).toHaveLength(1));
    expect(api.patches[0].body).not.toHaveProperty('suggestOnly');
    fireEvent.click(await screen.findByRole('button', { name: /edit rule refunds/i }));
    await chooseOption(screen.getByLabelText(DELIVERY), 'Send the reply');
    fireEvent.click(saveButton());
    await waitFor(() => expect(api.patches).toHaveLength(2));
    expect(api.patches[1].body).toMatchObject({ suggestOnly: false });
  });

  it('the list tags only the rule that suggests', async () => {
    api.rules = [
      { ...refundRule, suggestOnly: true },
      { ...refundRule, id: 2, name: 'Shipping', keywords: ['shipping'], suggestOnly: false },
      { ...refundRule, id: 3, name: 'Returns', keywords: ['returns'] },
    ];
    renderSection();
    const list = await screen.findByRole('list', { name: 'Keyword rules' });
    expect(within(list).getAllByText('Suggests only')).toHaveLength(1);
  });

  it('CONTROL: an older backend offers no choice and is sent no field', async () => {
    api.meta = {};
    renderSection();
    await openNewRule();
    expect(screen.queryByText(DELIVERY)).toBeNull();
    fillNewRule();
    fireEvent.click(saveButton());
    await waitFor(() => expect(api.posts).toHaveLength(1));
    expect(api.posts[0]).not.toHaveProperty('suggestOnly');
  });
});
