/**
 * Keyword auto-reply rules: "Add the customer's order details" (BE lookupOrder + {{order_status}}).
 * The checkbox only on a backend that has it, the placeholder it inserts (once), unticking that
 * never edits the text, the server's refusal under the reply, the "no lookup" hint and the list
 * pill. Runs the real service over a fake apiClient. Invented data.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';

const api = vi.hoisted(() => ({
  rules: [] as Record<string, unknown>[],
  /** The list's top-level flag; undefined = not sent. */
  available: undefined as boolean | undefined,
  posts: [] as Record<string, unknown>[],
  patches: [] as { url: string; body: Record<string, unknown> }[],
  postError: null as Error | null,
}));

vi.mock('@/lib/api-client', () => ({
  apiClient: {
    get: (url: string) =>
      Promise.resolve({
        data:
          url === '/api/ai/providers'
            ? {
                success: true,
                data: {
                  enabled: [{ provider: 'openai' }],
                  available: [],
                  platform: { active: false },
                },
              }
            : {
                success: true,
                data: api.rules,
                ...(api.available === undefined ? {} : { orderLookupAvailable: api.available }),
              },
      }),
    post: (_url: string, body: Record<string, unknown>) => {
      if (api.postError) return Promise.reject(api.postError);
      api.posts.push(body);
      return Promise.resolve({
        data: { success: true, data: { id: 99, enabled: true, lookupOrder: false, ...body } },
      });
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
const { ORDER_LOOKUP_UNAVAILABLE, ORDER_PLACEHOLDER_LEFT, ORDER_PLACEHOLDER_LEFT_NO_TICK } =
  await import('../autoReplyRuleOrderLookup');

const LABEL = "Add the customer's order details";
const PLACEHOLDER = '{{order_status}}';
const statusRule = {
  id: 1,
  name: 'Order status',
  keywords: ['where is my parcel'],
  replyText: 'Thanks for asking.',
  enabled: true,
  lookupOrder: false,
};

beforeEach(() => {
  api.rules = [];
  api.available = undefined;
  api.posts = [];
  api.patches = [];
  api.postError = null;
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
const form = () => screen.getByTestId('auto-reply-rule-form');
const box = (): HTMLInputElement => within(form()).getByLabelText(LABEL);
const reply = (): HTMLTextAreaElement => within(form()).getByLabelText('Reply text');
const save = () =>
  fireEvent.click(within(form()).getByRole('button', { name: /add rule|save rule/i }));
const openEdit = async () => {
  await screen.findByText('Order status');
  fireEvent.click(screen.getByRole('button', { name: /edit rule/i }));
};
const openNew = async () => {
  await screen.findByText(/No keyword rules yet/);
  fireEvent.click(screen.getByRole('button', { name: /add rule/i }));
  fireEvent.change(screen.getByLabelText('Keywords', { selector: 'input' }), {
    target: { value: 'parcel status' },
  });
  fireEvent.change(reply(), { target: { value: 'Hello,' } });
};

describe("Keyword rules: add the customer's order details", () => {
  it('an older backend (no lookupOrder on rules, no flag): no checkbox, nothing sent', async () => {
    const { lookupOrder: _dropped, ...older } = statusRule;
    api.rules = [older];
    renderSection();
    await openEdit();
    expect(within(form()).queryByLabelText(LABEL)).toBeNull();
    expect(form()).not.toHaveTextContent(PLACEHOLDER);
    save();
    await waitFor(() => expect(api.patches).toHaveLength(1));
    expect(api.patches[0].body).not.toHaveProperty('lookupOrder');
  });

  it('no rules and no flag: hidden (an older backend would mail the placeholder as written)', async () => {
    renderSection();
    await openNew();
    expect(within(form()).queryByLabelText(LABEL)).toBeNull();
  });

  it('a new backend: ticking inserts the placeholder once, on its own line, and saves lookupOrder', async () => {
    api.rules = [statusRule];
    renderSection();
    await openEdit();
    expect(box().checked).toBe(false);
    expect(form()).toHaveTextContent(/Looks up the order by the number in the email/);
    expect(screen.getByTestId('auto-reply-rule-placeholders')).toHaveTextContent(PLACEHOLDER);
    fireEvent.click(box());
    expect(reply().value).toBe(`Thanks for asking.\n\n${PLACEHOLDER}`);
    // Untick + tick again: the placeholder is already there, so it is not added a second time.
    fireEvent.click(box());
    fireEvent.click(box());
    expect(reply().value.split(PLACEHOLDER)).toHaveLength(2);
    save();
    await waitFor(() => expect(api.patches).toHaveLength(1));
    expect(api.patches[0].body).toMatchObject({
      lookupOrder: true,
      replyText: `Thanks for asking.\n\n${PLACEHOLDER}`,
    });
  });

  it('an unchanged edit does not send lookupOrder; a new rule always does', async () => {
    api.available = true;
    renderSection();
    await openNew();
    save();
    await waitFor(() => expect(api.posts).toHaveLength(1));
    expect(api.posts[0]).toMatchObject({ lookupOrder: false });
    cleanup();
    api.rules = [statusRule];
    renderSection();
    await openEdit();
    save();
    await waitFor(() => expect(api.patches).toHaveLength(1));
    expect(api.patches[0].body).not.toHaveProperty('lookupOrder');
  });

  it('unticking keeps the text, says the placeholder must go, and removes it only on the click', async () => {
    api.rules = [{ ...statusRule, lookupOrder: true, replyText: `Hi.\n\n${PLACEHOLDER}\n\nBye` }];
    renderSection();
    await openEdit();
    expect(box().checked).toBe(true);
    fireEvent.click(box());
    expect(reply().value).toBe(`Hi.\n\n${PLACEHOLDER}\n\nBye`);
    expect(within(form()).getByRole('status')).toHaveTextContent(ORDER_PLACEHOLDER_LEFT);
    save(); // refused inline, as the backend would
    expect(api.patches).toHaveLength(0);
    expect(within(form()).getAllByText(/is filled only when/).length).toBeGreaterThan(0);
    fireEvent.click(within(form()).getByRole('button', { name: 'Remove placeholder' }));
    expect(reply().value).toBe('Hi.\n\nBye');
    expect(within(form()).queryByRole('status')).toBeNull();
  });

  it("the server's 400 on replyText shows under the reply field", async () => {
    const refusal = 'The reply needs {{order_status}} where the order details go.';
    api.available = true;
    api.postError = Object.assign(new Error(refusal), {
      status: 400,
      data: { success: false, error: refusal, code: 'VALIDATION_FAILED', fields: ['replyText'] },
    });
    renderSection();
    await openNew();
    fireEvent.click(box());
    save();
    expect(await within(form()).findByText(refusal)).toBeTruthy();
    expect(reply()).toHaveAttribute('aria-invalid', 'true');
  });

  it.each([
    [false, true],
    [true, false],
    [undefined, false],
  ])('orderLookupAvailable %s: the "no lookup" hint shown = %s', async (available, shown) => {
    api.available = available;
    api.rules = [statusRule];
    renderSection();
    await openEdit();
    expect(within(form()).queryByText(ORDER_LOOKUP_UNAVAILABLE) !== null).toBe(shown);
  });

  it.each([
    [false, true],
    [true, false],
    [undefined, false],
  ])('orderLookupAvailable %s, box not ticked: disabled = %s', async (available, disabled) => {
    api.available = available;
    api.rules = [statusRule];
    renderSection();
    await openEdit();
    expect(box().checked).toBe(false);
    if (disabled) expect(box()).toBeInactive();
    else expect(box()).not.toBeInactive();
  });

  it('no lookup allowed: the warning stays and the box points to it, so the disabled state says why', async () => {
    api.available = false;
    api.rules = [statusRule];
    renderSection();
    await openEdit();
    const warning = within(form()).getByText(ORDER_LOOKUP_UNAVAILABLE);
    expect(warning.id).not.toBe('');
    const describedBy = (box().getAttribute('aria-describedby') ?? '').split(' ');
    expect(describedBy).toContain(warning.id);
    expect(describedBy).toContain('auto-reply-rule-order-help');
    // jsdom, unlike a browser, delivers a synthetic click to a disabled box; the tick must still do
    // nothing (the reply text is what a tick would change).
    fireEvent.click(box());
    expect(reply().value).toBe(statusRule.replyText);
  });

  it('no lookup allowed: a rule already ticked stays ticked, can be unticked, and the placeholder warning still works', async () => {
    api.available = false;
    api.rules = [{ ...statusRule, lookupOrder: true, replyText: `Hi.\n\n${PLACEHOLDER}` }];
    renderSection();
    await openEdit();
    expect(box().checked).toBe(true);
    expect(box()).not.toBeInactive();
    fireEvent.click(box());
    expect(box().checked).toBe(false);
    expect(box()).toBeInactive();
    expect(
      within(within(form()).getByRole('status')).getByText(/is filled only when/).textContent
    ).toBe(ORDER_PLACEHOLDER_LEFT_NO_TICK);
    fireEvent.click(within(form()).getByRole('button', { name: 'Remove placeholder' }));
    expect(reply().value).toBe('Hi.');
    save();
    await waitFor(() => expect(api.patches).toHaveLength(1));
    expect(api.patches[0].body.lookupOrder).toBe(false);
  });

  it.each<[boolean | undefined, string]>([
    [false, 'remove only'],
    [true, 'remove or tick again'],
    [undefined, 'remove or tick again'],
  ])(
    'orderLookupAvailable %s: the placeholder-left status and save refusal offer %s',
    async (available) => {
      const expected =
        available === false ? ORDER_PLACEHOLDER_LEFT_NO_TICK : ORDER_PLACEHOLDER_LEFT;
      api.available = available;
      api.rules = [{ ...statusRule, lookupOrder: true, replyText: `Hi.\n\n${PLACEHOLDER}` }];
      renderSection();
      await openEdit();
      fireEvent.click(box());
      expect(
        within(within(form()).getByRole('status')).getByText(/is filled only when/).textContent
      ).toBe(expected);
      save();
      expect(api.patches).toHaveLength(0);
      const shown = within(form())
        .getAllByText(/is filled only when/)
        .map((node) => node.textContent);
      expect(shown.every((text) => text === expected)).toBe(true);
      expect(shown.length).toBeGreaterThan(1); // the status and the refusal under the reply
      expect(shown.some((text) => text?.includes('tick the box again'))).toBe(available !== false);
    }
  );

  it('the list tags a rule with order details, and not one without (control)', async () => {
    api.rules = [
      statusRule,
      { ...statusRule, id: 2, name: 'Tracking', keywords: ['tracking'], lookupOrder: true },
    ];
    renderSection();
    const list = await screen.findByRole('list', { name: 'Keyword rules' });
    const items = within(list).getAllByRole('listitem');
    expect(within(items[0]).queryByText('Order details')).toBeNull();
    expect(within(items[1]).getByText('Order details')).toBeTruthy();
  });
});
