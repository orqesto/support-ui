/**
 * Keyword auto-reply rules: the rule's description ("What this rule covers", BE 2026-11-30) — the
 * field, its counter, the save payload (trimmed, empty → null, sent only when written or changed)
 * and a backend that does not send the field (no field shown; a dropped description is said).
 * Runs the real service over a fake apiClient. Invented data.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';

const api = vi.hoisted(() => ({
  rules: [] as Record<string, unknown>[],
  posts: [] as unknown[],
  patches: [] as { url: string; body: unknown }[],
  /** An older backend: it ignores the field and its rows never carry it. */
  older: false,
}));
const strip = (row: Record<string, unknown>) => {
  if (!api.older) return row;
  const { description: _dropped, ...rest } = row;
  return rest;
};

vi.mock('@/lib/api-client', () => ({
  apiClient: {
    get: (url: string) =>
      Promise.resolve({
        data: {
          success: true,
          data:
            url === '/api/ai/providers'
              ? { enabled: [{ provider: 'openai' }], available: [], platform: { active: false } }
              : api.rules.map(strip),
        },
      }),
    post: (_url: string, body: Record<string, unknown>) => {
      api.posts.push(body);
      const row = { id: 99, enabled: true, description: null, ...body };
      return Promise.resolve({ data: { success: true, data: strip(row) } });
    },
    patch: (url: string, body: Record<string, unknown>) => {
      api.patches.push({ url, body });
      const id = Number(url.split('/').pop());
      const current = api.rules.find((rule) => rule['id'] === id) ?? {};
      return Promise.resolve({ data: { success: true, data: strip({ ...current, ...body, id }) } });
    },
    delete: () => Promise.resolve({ data: { success: true } }),
  },
}));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), info: vi.fn() } }));
vi.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({ hasPermission: () => true }),
}));

const { AutoReplyRulesSection } = await import('../AutoReplyRulesSection');
const { descriptionPayload, RULE_DESCRIPTION_NOT_STORED, errorsFromFields } = await import(
  '../autoReplyRuleForm'
);

const LABEL = 'What this rule covers (one sentence)';
const refundRule = {
  id: 1,
  name: 'Refunds',
  keywords: ['refund', 'money back'],
  replyText: 'Our refund policy: example.com/refunds',
  enabled: true,
  description: 'The customer asks for their money back',
};
const alerts: { description?: string; variant?: string }[] = [];

beforeEach(() => {
  api.rules = [];
  api.posts = [];
  api.patches = [];
  api.older = false;
  alerts.length = 0;
});
afterEach(cleanup);

const renderSection = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <AutoReplyRulesSection
          canManage
          autoReplyEnabled
          onShowAlert={(alert) => alerts.push(alert)}
        />
      </MemoryRouter>
    </QueryClientProvider>
  );
const form = () => screen.getByTestId('auto-reply-rule-form');
const field = (): HTMLInputElement => within(form()).getByLabelText(LABEL);
const save = () =>
  fireEvent.click(within(form()).getByRole('button', { name: /add rule|save rule/i }));
const openNewRule = async () => {
  await screen.findByText(/No keyword rules yet/);
  fireEvent.click(screen.getByRole('button', { name: /add rule/i }));
  fireEvent.change(screen.getByLabelText('Keywords', { selector: 'input' }), {
    target: { value: 'refund' },
  });
  fireEvent.change(screen.getByLabelText('Reply text'), { target: { value: 'See example.com' } });
};
const openEdit = async () => {
  await screen.findByText('Refunds');
  fireEvent.click(screen.getByRole('button', { name: /edit/i }));
};

describe('Keyword rules: what the rule covers (2026-11-30)', () => {
  it('a new rule: the field with its help and counter; left empty, the field is not sent', async () => {
    renderSection();
    await openNewRule();
    expect(field()).toHaveValue('');
    expect(field()).toHaveAttribute('maxlength', '200');
    expect(form()).toHaveTextContent(/also answers emails that mean this, in any language/);
    expect(screen.getByTestId('rule-description-count')).toHaveTextContent('0/200');
    save();
    await waitFor(() => expect(api.posts).toHaveLength(1));
    expect(api.posts[0]).not.toHaveProperty('description');
  });

  it('a new rule with a description: sent as one trimmed line, and the counter follows', async () => {
    renderSection();
    await openNewRule();
    fireEvent.change(field(), { target: { value: '  Asks for a   refund ' } });
    expect(screen.getByTestId('rule-description-count')).toHaveTextContent('22/200');
    save();
    await waitFor(() => expect(api.posts).toHaveLength(1));
    expect(api.posts[0]).toMatchObject({ description: 'Asks for a refund' });
    expect(alerts.at(-1)).toMatchObject({ description: 'Keyword rule saved', variant: 'success' });
  });

  it('an edit shows the stored description and does not send it unchanged', async () => {
    api.rules = [refundRule];
    renderSection();
    await openEdit();
    expect(field()).toHaveValue(refundRule.description);
    save();
    await waitFor(() => expect(api.patches).toHaveLength(1));
    expect(api.patches[0].body).not.toHaveProperty('description');
  });

  it('an edit sends a changed description, and null when it is emptied', async () => {
    api.rules = [refundRule];
    renderSection();
    await openEdit();
    fireEvent.change(field(), { target: { value: 'Wants a refund' } });
    save();
    await waitFor(() => expect(api.patches).toHaveLength(1));
    expect(api.patches[0].body).toMatchObject({ description: 'Wants a refund' });
    cleanup();
    api.patches = [];
    renderSection();
    await openEdit();
    fireEvent.change(field(), { target: { value: '   ' } });
    save();
    await waitFor(() => expect(api.patches).toHaveLength(1));
    expect(api.patches[0].body).toMatchObject({ description: null });
  });

  it('an older backend (its rows carry no description): no field, and nothing is sent', async () => {
    api.older = true;
    api.rules = [refundRule];
    renderSection();
    await openEdit();
    expect(within(form()).queryByLabelText(LABEL)).not.toBeInTheDocument();
    expect(screen.queryByTestId('rule-description-count')).not.toBeInTheDocument();
    save();
    await waitFor(() => expect(api.patches).toHaveLength(1));
    expect(api.patches[0].body).not.toHaveProperty('description');
  });

  it('an older backend with no rule to tell by: a dropped description is said, not "saved"', async () => {
    api.older = true;
    renderSection();
    await openNewRule();
    fireEvent.change(field(), { target: { value: 'Asks for a refund' } });
    save();
    await waitFor(() => expect(alerts).toHaveLength(1));
    expect(alerts[0]).toMatchObject({
      description: RULE_DESCRIPTION_NOT_STORED,
      variant: 'warning',
    });
  });
});

describe('descriptionPayload — sent only when written or changed', () => {
  it('a new rule', () => {
    expect(descriptionPayload('', undefined)).toEqual({});
    expect(descriptionPayload('  \n ', undefined)).toEqual({});
    expect(descriptionPayload(' Asks  for a refund ', undefined)).toEqual({
      description: 'Asks for a refund',
    });
  });

  it('tabs and line breaks become single spaces: one line, as the backend stores it', () => {
    expect(descriptionPayload(' a\nb\r\n c\td ', undefined)).toEqual({ description: 'a b c d' });
    expect(descriptionPayload('a\tb', 'a b')).toEqual({});
  });

  it("a refused description: the backend's own words when they are about it", () => {
    const own = 'The description is a sentence of text, or empty.';
    expect(errorsFromFields(['description'], own)).toEqual({ description: own });
    // Refused with another field: still its own message when the message names it…
    expect(errorsFromFields(['name', 'description'], own).description).toBe(own);
    // …and never another field's message, nor a claim about length nobody made.
    const other = errorsFromFields(['name', 'description'], 'The name is too long.').description;
    expect(other).toMatch(/^The description was not accepted/);
    expect(errorsFromFields(['description']).description).toMatch(
      /^The description was not accepted/
    );
  });

  it('an edit', () => {
    expect(descriptionPayload('Asks for a refund', 'Asks for a refund')).toEqual({});
    expect(descriptionPayload(' Asks for a refund ', 'Asks for a refund')).toEqual({});
    expect(descriptionPayload('', null)).toEqual({});
    expect(descriptionPayload('', 'Asks for a refund')).toEqual({ description: null });
    expect(descriptionPayload('Wants money back', null)).toEqual({
      description: 'Wants money back',
    });
  });

  it('a 400 that names the field puts its message under it', () => {
    expect(
      errorsFromFields(['description'], 'The description can be at most 200 characters.')
    ).toEqual({ description: 'The description can be at most 200 characters.' });
  });
});
