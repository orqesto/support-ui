/**
 * Settings → AI → Bot texts: four cards per language, "Your text" / "Built-in" badges, save with the
 * trimmed text, "Use built-in", the hand-over offer switch, inline errors, and the read-only
 * notice on a 403. Runs the real service over a fake apiClient. Invented data.
 */
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { chooseOption } from '@/test/chooseOption';

const api = vi.hoisted(() => ({
  texts: [] as { key: string; language: string; text: string; source: string }[],
  offerEnabled: false,
  gets: 0,
  getError: null as Error | null,
  puts: [] as { url: string; body: unknown }[],
  deletes: [] as string[],
  putError: null as Error | null,
}));

vi.mock('@/lib/api-client', () => ({
  apiClient: {
    get: () => {
      api.gets += 1;
      if (api.getError) return Promise.reject(api.getError);
      return Promise.resolve({
        data: { success: true, data: { offerEnabled: api.offerEnabled, texts: api.texts } },
      });
    },
    put: (url: string, body: Record<string, unknown>) => {
      api.puts.push({ url, body });
      if (api.putError) return Promise.reject(api.putError);
      if (url.endsWith('/enabled')) api.offerEnabled = body['enabled'] === true;
      return Promise.resolve({ data: { success: true, data: {} } });
    },
    delete: (url: string) => {
      api.deletes.push(url);
      return Promise.resolve({ data: { success: true, data: {} } });
    },
  },
}));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), info: vi.fn() } }));

const { BotTextsSection } = await import('../BotTextsSection');

const KEYS = ['out_of_scope_decline', 'escalation_offer', 'no_answer', 'low_confidence'] as const;
const LANGUAGES = ['en', 'ru', 'uk', 'de', 'es', 'fr', 'zh', 'it', 'pt', 'pl', 'tr', 'ja'];

const seed = () => {
  api.texts = KEYS.flatMap((key) =>
    LANGUAGES.map((language) => ({
      key,
      language,
      text: `Built-in ${key} ${language}`,
      source: 'built_in',
    }))
  );
};
const setText = (key: string, language: string, text: string, source: string) => {
  api.texts = api.texts.map((row) =>
    row.key === key && row.language === language ? { ...row, text, source } : row
  );
};

beforeEach(() => {
  seed();
  api.offerEnabled = false;
  api.gets = 0;
  api.getError = null;
  api.puts = [];
  api.deletes = [];
  api.putError = null;
});
afterEach(cleanup);

const card = (name: string) => screen.getByRole('group', { name });
const ready = () => screen.findByText('Out-of-scope decline');

describe('BotTextsSection', () => {
  it('renders the four cards in English from the GET', async () => {
    render(<BotTextsSection />);
    await ready();
    for (const label of [
      'Out-of-scope decline',
      'Hand-over offer',
      'No answer',
      'Low confidence',
    ]) {
      expect(card(label)).toBeTruthy();
    }
    expect(within(card('No answer')).getByRole('textbox')).toHaveProperty(
      'value',
      'Built-in no_answer en'
    );
  });

  it('marks a workspace text "Your text" and a built-in one "Built-in"', async () => {
    setText('no_answer', 'en', 'We will get back to you.', 'workspace');
    render(<BotTextsSection />);
    await ready();
    expect(within(card('No answer')).getByText('Your text')).toBeTruthy();
    expect(within(card('Low confidence')).getByText('Built-in')).toBeTruthy();
  });

  it('shows the texts of the language picked', async () => {
    render(<BotTextsSection />);
    await ready();
    await chooseOption(screen.getByRole('combobox', { name: 'Language' }), /Deutsch|German/);
    expect(within(card('No answer')).getByRole('textbox')).toHaveProperty(
      'value',
      'Built-in no_answer de'
    );
  });

  it('Save sends the trimmed text for the language shown, then refetches', async () => {
    render(<BotTextsSection />);
    await ready();
    const area = within(card('No answer')).getByRole('textbox');
    fireEvent.change(area, { target: { value: '  Sorry, no answer.  ' } });
    setText('no_answer', 'en', 'Sorry, no answer.', 'workspace');
    fireEvent.click(within(card('No answer')).getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(api.puts).toEqual([
        { url: '/api/bot-texts/no_answer/en', body: { text: 'Sorry, no answer.' } },
      ])
    );
    await waitFor(() => expect(api.gets).toBe(2));
    await waitFor(() => expect(within(card('No answer')).getByText('Your text')).toBeTruthy());
  });

  it('disables Save for whitespace only, over 1,000 characters, and < or >; 1,000 is allowed', async () => {
    render(<BotTextsSection />);
    await ready();
    const cardEl = card('Low confidence');
    const area = within(cardEl).getByRole('textbox');
    const save = () => within(cardEl).getByRole('button', { name: 'Save' });
    const disabled = () =>
      save().getAttribute('aria-disabled') === 'true' || save().hasAttribute('disabled');

    fireEvent.change(area, { target: { value: '   ' } });
    expect(disabled()).toBe(true);
    fireEvent.change(area, { target: { value: 'a'.repeat(1001) } });
    expect(disabled()).toBe(true);
    fireEvent.change(area, { target: { value: 'a'.repeat(1000) } });
    expect(disabled()).toBe(false);
    fireEvent.change(area, { target: { value: 'a < b' } });
    expect(disabled()).toBe(true);
    expect(within(cardEl).getByText(/< or >/)).toBeTruthy();
    fireEvent.change(area, { target: { value: 'a > b' } });
    expect(disabled()).toBe(true);
    fireEvent.click(save());
    expect(api.puts).toEqual([]);
  });

  it('"Use built-in" sends DELETE and shows the built-in text', async () => {
    setText('no_answer', 'en', 'We will get back to you.', 'workspace');
    render(<BotTextsSection />);
    await ready();
    expect(within(card('No answer')).getByRole('textbox')).toHaveProperty(
      'value',
      'We will get back to you.'
    );
    setText('no_answer', 'en', 'Built-in no_answer en', 'built_in');
    fireEvent.click(within(card('No answer')).getByRole('button', { name: 'Use built-in' }));
    await waitFor(() => expect(api.deletes).toEqual(['/api/bot-texts/no_answer/en']));
    await waitFor(() =>
      expect(within(card('No answer')).getByRole('textbox')).toHaveProperty(
        'value',
        'Built-in no_answer en'
      )
    );
    expect(within(card('No answer')).getByText('Built-in')).toBeTruthy();
  });

  it('the offer switch shows the GET state and sends the toggle workspace-wide', async () => {
    render(<BotTextsSection />);
    await ready();
    const sw = within(card('Hand-over offer')).getByRole('switch');
    expect(sw.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(sw);
    await waitFor(() =>
      expect(api.puts).toEqual([
        { url: '/api/bot-texts/escalation_offer/enabled', body: { enabled: true } },
      ])
    );
    await waitFor(() =>
      expect(within(card('Hand-over offer')).getByRole('switch').getAttribute('aria-checked')).toBe(
        'true'
      )
    );
    expect(only(card('No answer'))).toBe(0);
  });

  it('shows a server refusal inline on that card and keeps the draft', async () => {
    api.putError = Object.assign(new Error('Request failed'), {
      response: { status: 400, data: { error: 'Text must be plain text' } },
    });
    render(<BotTextsSection />);
    await ready();
    const cardEl = card('No answer');
    fireEvent.change(within(cardEl).getByRole('textbox'), { target: { value: 'My draft' } });
    fireEvent.click(within(cardEl).getByRole('button', { name: 'Save' }));
    expect(await within(cardEl).findByText(/Text must be plain text/)).toBeTruthy();
    expect(within(cardEl).getByRole('textbox')).toHaveProperty('value', 'My draft');
    expect(within(card('Low confidence')).queryByText(/Text must be plain text/)).toBeNull();
  });

  it('a 403 on the GET shows a read-only notice and no cards', async () => {
    api.getError = Object.assign(new Error('Forbidden'), { response: { status: 403, data: {} } });
    render(<BotTextsSection />);
    expect(await screen.findByText(/read-only|do not have permission/i)).toBeTruthy();
    expect(screen.queryByText('Out-of-scope decline')).toBeNull();
  });
});

/** Switch count inside a card: only the offer card has one. */
const only = (el: HTMLElement) => within(el).queryAllByRole('switch').length;
