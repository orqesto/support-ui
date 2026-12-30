/**
 * Settings → AI → Bot texts: four cards per language, "Your text" / "Built-in" badges, save with the
 * trimmed text, "Use built-in", the hand-over offer switch, inline errors, and the read-only
 * notice on a 403. Runs the real service over a fake apiClient. Invented data.
 */
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { chooseOption, listOptions } from '@/test/chooseOption';

const api = vi.hoisted(() => ({
  /** The workspace's stored rows, "key:language" -> text (a model of the real backend). */
  rows: new Map<string, string>(),
  offerEnabled: false,
  /** The languages the backend has texts in (19 today; 12 before the seven were added). */
  languages: [] as string[],
  /** The fixed out-of-scope decline is switched on for the workspace (backend flag). */
  declineInUse: false,
  gets: 0,
  getError: null as Error | null,
  puts: [] as { url: string; body: unknown }[],
  deletes: [] as string[],
  putError: null as Error | null,
  deleteError: null as Error | null,
}));

const builtIn = (key: string, language: string) => `Built-in ${key} ${language}`;

vi.mock('@/lib/api-client', () => ({
  apiClient: {
    // Like the backend: a stored row shows as "workspace" unless its text IS the built-in text.
    get: () => {
      api.gets += 1;
      if (api.getError) return Promise.reject(api.getError);
      const texts = [
        'out_of_scope_decline',
        'escalation_offer',
        'no_answer',
        'low_confidence',
      ].flatMap((key) =>
        api.languages.map((language) => {
          const stored = api.rows.get(`${key}:${language}`);
          const text = stored ?? builtIn(key, language);
          return {
            key,
            language,
            text,
            source:
              stored !== undefined && stored !== builtIn(key, language) ? 'workspace' : 'built_in',
          };
        })
      );
      return Promise.resolve({
        data: {
          success: true,
          data: { offerEnabled: api.offerEnabled, declineInUse: api.declineInUse, texts },
        },
      });
    },
    put: (url: string, body: Record<string, unknown>) => {
      api.puts.push({ url, body });
      if (api.putError) return Promise.reject(api.putError);
      if (url.endsWith('/enabled')) {
        api.offerEnabled = body['enabled'] === true;
        // Switching On with no English offer row inserts the built-in text as a row.
        if (api.offerEnabled && !api.rows.has('escalation_offer:en')) {
          api.rows.set('escalation_offer:en', builtIn('escalation_offer', 'en'));
        }
      } else {
        const [, , , key, language] = url.split('/');
        const text = String(body['text']);
        api.rows.set(`${key}:${language}`, text);
        // Like the backend PUT: data.source follows the GET rule.
        return Promise.resolve({
          data: {
            success: true,
            data: {
              key,
              language,
              text,
              source: text === builtIn(String(key), String(language)) ? 'built_in' : 'workspace',
            },
          },
        });
      }
      return Promise.resolve({ data: { success: true, data: {} } });
    },
    delete: (url: string) => {
      api.deletes.push(url);
      if (api.deleteError) return Promise.reject(api.deleteError);
      const [, , , key, language] = url.split('/');
      // The offer keeps a row holding the built-in text (deleting it would switch the offer off).
      if (key === 'escalation_offer') {
        if (api.rows.has(`${key}:${language}`))
          api.rows.set(`${key}:${language}`, builtIn(key, language));
      } else api.rows.delete(`${key}:${language}`);
      return Promise.resolve({ data: { success: true, data: {} } });
    },
  },
}));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), info: vi.fn() } }));

const { BotTextsSection } = await import('../BotTextsSection');

const setRow = (key: string, language: string, text: string) => {
  api.rows.set(`${key}:${language}`, text);
};

const OLD_BACKEND = ['en', 'ru', 'uk', 'de', 'es', 'fr', 'zh', 'it', 'pt', 'pl', 'tr', 'ja'];
const NEW_BACKEND = [...OLD_BACKEND, 'nl', 'cs', 'lv', 'et', 'lt', 'ar', 'ko'];

beforeEach(() => {
  api.languages = NEW_BACKEND;
  api.rows = new Map();
  api.offerEnabled = false;
  api.declineInUse = false;
  api.gets = 0;
  api.getError = null;
  api.puts = [];
  api.deletes = [];
  api.putError = null;
  api.deleteError = null;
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
    setRow('no_answer', 'en', 'We will get back to you.');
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

  it('offers every language the backend returned texts for: 19 from today’s backend', async () => {
    render(<BotTextsSection />);
    await ready();
    expect(await listOptions(screen.getByRole('combobox', { name: 'Language' }))).toEqual([
      'English',
      'Russian',
      'Ukrainian',
      'German',
      'Spanish',
      'French',
      'Chinese',
      'Italian',
      'Portuguese',
      'Polish',
      'Turkish',
      'Japanese',
      'Dutch',
      'Czech',
      'Latvian',
      'Estonian',
      'Lithuanian',
      'Arabic',
      'Korean',
    ]);
  });

  it('an older backend that returns 12 languages gets 12: none it would refuse to save', async () => {
    api.languages = OLD_BACKEND;
    render(<BotTextsSection />);
    await ready();
    const offered = await listOptions(screen.getByRole('combobox', { name: 'Language' }));
    expect(offered).toHaveLength(12);
    expect(offered).not.toContain('Latvian');
    expect(offered).toContain('Japanese');
  });

  it('a text in a new language is edited, saved and set back to the built-in one', async () => {
    render(<BotTextsSection />);
    await ready();
    await chooseOption(screen.getByRole('combobox', { name: 'Language' }), 'Latvian');
    const box = () => within(card('No answer')).getByRole('textbox');
    expect(box()).toHaveProperty('value', 'Built-in no_answer lv');
    fireEvent.change(box(), { target: { value: 'Atbildes nav.' } });
    fireEvent.click(within(card('No answer')).getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(api.puts).toEqual([
        { url: '/api/bot-texts/no_answer/lv', body: { text: 'Atbildes nav.' } },
      ])
    );
    await waitFor(() => expect(within(card('No answer')).getByText('Your text')).toBeTruthy());
    fireEvent.click(within(card('No answer')).getByRole('button', { name: 'Use built-in' }));
    await waitFor(() => expect(api.deletes).toEqual(['/api/bot-texts/no_answer/lv']));
    await waitFor(() => expect(box()).toHaveProperty('value', 'Built-in no_answer lv'));
  });

  it('keeps an unsaved draft per language, marks the card, and clears the mark on save', async () => {
    render(<BotTextsSection />);
    await ready();
    const box = () => within(card('No answer')).getByRole('textbox');
    expect(within(card('No answer')).queryByText('Unsaved changes')).toBeNull();
    fireEvent.change(box(), { target: { value: 'My English draft' } });
    expect(within(card('No answer')).getByText('Unsaved changes')).toBeTruthy();
    await chooseOption(screen.getByRole('combobox', { name: 'Language' }), /Deutsch|German/);
    expect(box()).toHaveProperty('value', 'Built-in no_answer de');
    expect(within(card('No answer')).queryByText('Unsaved changes')).toBeNull();
    await chooseOption(screen.getByRole('combobox', { name: 'Language' }), /English/);
    expect(box()).toHaveProperty('value', 'My English draft');
    expect(within(card('No answer')).getByText('Unsaved changes')).toBeTruthy();
    fireEvent.click(within(card('No answer')).getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(within(card('No answer')).queryByText('Unsaved changes')).toBeNull()
    );
    expect(box()).toHaveProperty('value', 'My English draft');
    expect(api.puts).toHaveLength(1);
  });

  it('Save sends the trimmed text for the language shown, then refetches', async () => {
    render(<BotTextsSection />);
    await ready();
    const area = within(card('No answer')).getByRole('textbox');
    fireEvent.change(area, { target: { value: '  Sorry, no answer.  ' } });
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
    setRow('no_answer', 'en', 'We will get back to you.');
    render(<BotTextsSection />);
    await ready();
    expect(within(card('No answer')).getByRole('textbox')).toHaveProperty(
      'value',
      'We will get back to you.'
    );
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

  it('"Use built-in" after an edit drops the draft: the built-in text shows, not "Unsaved changes"', async () => {
    setRow('no_answer', 'en', 'We will get back to you.');
    render(<BotTextsSection />);
    await ready();
    const box = () => within(card('No answer')).getByRole('textbox');
    fireEvent.change(box(), { target: { value: 'An edit not saved' } });
    expect(within(card('No answer')).getByText('Unsaved changes')).toBeTruthy();
    fireEvent.click(within(card('No answer')).getByRole('button', { name: 'Use built-in' }));
    await waitFor(() => expect(api.deletes).toEqual(['/api/bot-texts/no_answer/en']));
    await waitFor(() => expect(box()).toHaveProperty('value', 'Built-in no_answer en'));
    expect(within(card('No answer')).queryByText('Unsaved changes')).toBeNull();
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

  it('offer card: custom text is "Your text", "Use built-in" turns it back to "Built-in"', async () => {
    setRow('escalation_offer', 'en', 'Shall I pass you to a colleague?');
    api.offerEnabled = true;
    render(<BotTextsSection />);
    await ready();
    const offer = () => card('Hand-over offer');
    expect(within(offer()).getByText('Your text')).toBeTruthy();
    fireEvent.click(within(offer()).getByRole('button', { name: 'Use built-in' }));
    await waitFor(() => expect(within(offer()).getByText('Built-in')).toBeTruthy());
    expect(within(offer()).getByRole('textbox')).toHaveProperty(
      'value',
      'Built-in escalation_offer en'
    );
    expect(within(offer()).queryByText('Your text')).toBeNull();
    // The offer row stays (On/Off kept), and "Use built-in" has nothing left to undo.
    expect(
      within(offer())
        .getByRole('button', { name: 'Use built-in' })
        .getAttribute('aria-disabled') === 'true' ||
        within(offer()).getByRole('button', { name: 'Use built-in' }).hasAttribute('disabled')
    ).toBe(true);
  });

  it('switching the offer On with no rows leaves the offer card "Built-in"', async () => {
    render(<BotTextsSection />);
    await ready();
    fireEvent.click(within(card('Hand-over offer')).getByRole('switch'));
    await waitFor(() =>
      expect(within(card('Hand-over offer')).getByRole('switch').getAttribute('aria-checked')).toBe(
        'true'
      )
    );
    expect(api.rows.get('escalation_offer:en')).toBe('Built-in escalation_offer en');
    expect(within(card('Hand-over offer')).getByText('Built-in')).toBeTruthy();
    expect(within(card('Hand-over offer')).queryByText('Your text')).toBeNull();
  });

  it('Save is disabled while the text equals the text in effect, and enabled once it differs', async () => {
    render(<BotTextsSection />);
    await ready();
    const cardEl = card('No answer');
    const save = () => within(cardEl).getByRole('button', { name: 'Save' });
    const disabled = () =>
      save().getAttribute('aria-disabled') === 'true' || save().hasAttribute('disabled');
    expect(disabled()).toBe(true);
    const area = within(cardEl).getByRole('textbox');
    fireEvent.change(area, { target: { value: '  Built-in no_answer en  ' } });
    expect(disabled()).toBe(true);
    fireEvent.change(area, { target: { value: 'Something else' } });
    expect(disabled()).toBe(false);
    fireEvent.click(save());
    expect(api.puts).toHaveLength(1);
  });

  it('a failed "Use built-in" shows the error on that card and keeps the text and badge', async () => {
    setRow('no_answer', 'en', 'We will get back to you.');
    api.deleteError = Object.assign(new Error('Request failed'), {
      response: { status: 400, data: { error: 'Could not reset this text' } },
    });
    render(<BotTextsSection />);
    await ready();
    const cardEl = card('No answer');
    fireEvent.click(within(cardEl).getByRole('button', { name: 'Use built-in' }));
    expect(await within(cardEl).findByText(/Could not reset this text/)).toBeTruthy();
    expect(within(cardEl).getByRole('textbox')).toHaveProperty('value', 'We will get back to you.');
    expect(within(cardEl).getByText('Your text')).toBeTruthy();
    expect(api.gets).toBe(1);
  });

  it('a refused offer switch shows the error in the offer card and leaves the state unchanged', async () => {
    api.putError = Object.assign(new Error('Request failed'), {
      response: { status: 400, data: { error: 'Switch refused' } },
    });
    render(<BotTextsSection />);
    await ready();
    const offer = card('Hand-over offer');
    fireEvent.click(within(offer).getByRole('switch'));
    expect(await within(offer).findByText(/Switch refused/)).toBeTruthy();
    const sw = within(offer).getByRole('switch');
    expect(sw.getAttribute('aria-checked')).toBe('false');
    expect(sw.getAttribute('aria-disabled')).not.toBe('true');
    expect(api.offerEnabled).toBe(false);
  });

  it('a failed refresh after a successful save keeps the cards and other drafts, with a notice', async () => {
    render(<BotTextsSection />);
    await ready();
    fireEvent.change(within(card('Low confidence')).getByRole('textbox'), {
      target: { value: 'Unsaved draft elsewhere' },
    });
    api.getError = Object.assign(new Error('Server error'), {
      response: { status: 500, data: {} },
    });
    fireEvent.change(within(card('No answer')).getByRole('textbox'), {
      target: { value: 'Brand new text' },
    });
    fireEvent.click(within(card('No answer')).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/Saved, but the texts could not be refreshed/)).toBeTruthy();
    expect(api.puts).toHaveLength(1);
    expect(screen.queryByText(/Could not load the bot texts/)).toBeNull();
    expect(within(card('Low confidence')).getByRole('textbox')).toHaveProperty(
      'value',
      'Unsaved draft elsewhere'
    );
    expect(within(card('No answer')).getByRole('textbox')).toHaveProperty(
      'value',
      'Brand new text'
    );
  });

  it('a save that succeeds when the refresh fails shows the saved text with no "Unsaved changes"', async () => {
    render(<BotTextsSection />);
    await ready();
    api.getError = Object.assign(new Error('Server error'), {
      response: { status: 500, data: {} },
    });
    const cardEl = card('No answer');
    fireEvent.change(within(cardEl).getByRole('textbox'), { target: { value: '  Saved text  ' } });
    expect(within(cardEl).getByText('Unsaved changes')).toBeTruthy();
    fireEvent.click(within(cardEl).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/Saved, but the texts could not be refreshed/)).toBeTruthy();
    expect(within(cardEl).getByRole('textbox')).toHaveProperty('value', 'Saved text');
    expect(within(cardEl).queryByText('Unsaved changes')).toBeNull();
    expect(within(cardEl).getByText('Your text')).toBeTruthy();
    const save = within(cardEl).getByRole('button', { name: 'Save' });
    expect(save.getAttribute('aria-disabled') === 'true' || save.hasAttribute('disabled')).toBe(
      true
    );
  });

  it('a save the backend calls built-in shows "Built-in" even when the refresh fails', async () => {
    render(<BotTextsSection />);
    await ready();
    const cardEl = card('No answer');
    fireEvent.change(within(cardEl).getByRole('textbox'), { target: { value: 'Mine first' } });
    fireEvent.click(within(cardEl).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(within(cardEl).getByText('Your text')).toBeTruthy());
    api.getError = Object.assign(new Error('Server error'), {
      response: { status: 500, data: {} },
    });
    fireEvent.change(within(cardEl).getByRole('textbox'), {
      target: { value: builtIn('no_answer', 'en') },
    });
    fireEvent.click(within(cardEl).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/Saved, but the texts could not be refreshed/)).toBeTruthy();
    expect(within(cardEl).getByText('Built-in')).toBeTruthy();
    expect(within(cardEl).queryByText('Your text')).toBeNull();
  });

  it('decline not in use yet: the decline card says so, and its text can still be edited and saved', async () => {
    api.declineInUse = false;
    render(<BotTextsSection />);
    await ready();
    const decline = card('Out-of-scope decline');
    expect(
      within(decline).getByText(/^Not in use yet: out-of-scope chats still get a written reply/)
    ).toBeTruthy();
    // Only on the decline card.
    expect(within(card('No answer')).queryByText(/Not in use yet/)).toBeNull();
    const box = within(decline).getByRole('textbox');
    // A textarea (not a Button): editing stays allowed while the decline is not in use.
    expect(box.hasAttribute('disabled')).toBe(false);
    fireEvent.change(box, { target: { value: 'Not something we cover.' } });
    fireEvent.click(within(decline).getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(api.puts).toContainEqual({
        url: '/api/bot-texts/out_of_scope_decline/en',
        body: { text: 'Not something we cover.' },
      })
    );
  });

  it('decline in use: no "not in use" note', async () => {
    api.declineInUse = true;
    render(<BotTextsSection />);
    await ready();
    expect(screen.queryByText(/Not in use yet/)).toBeNull();
  });

  it('the offer switch is described by its help text; a refused text is tied to its textarea', async () => {
    render(<BotTextsSection />);
    await ready();
    const toggle = within(card('Hand-over offer')).getByRole('switch');
    const helpId = toggle.getAttribute('aria-describedby') ?? '';
    expect(document.getElementById(helpId)?.textContent).toMatch(
      /out-of-scope question always offers a hand-over/
    );
    const box = within(card('No answer')).getByRole('textbox');
    expect(box.getAttribute('aria-invalid')).toBeNull();
    fireEvent.change(box, { target: { value: 'a < b' } });
    expect(box.getAttribute('aria-invalid')).toBe('true');
    const problemId = box.getAttribute('aria-describedby') ?? '';
    expect(document.getElementById(problemId)?.textContent).toMatch(/remove any < or >/);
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
