/**
 * Platform Defaults → Match rules by meaning (BE 2026-11-30): the switch and the cap are saved
 * with a PARTIAL PUT /settings/drafts `{ keywordMeaningMatch }` — only what changed, the bounds
 * the server sent enforced before the request. A backend that predates it: the card says so.
 */
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const puts: { url: string; body: unknown }[] = [];
vi.mock('@/lib/api-client', () => ({
  apiClient: {
    put: (url: string, body: unknown) => {
      puts.push({ url, body });
      return Promise.resolve({ data: { success: true } });
    },
    get: () => Promise.resolve({ data: { success: true, data: {} } }),
  },
}));
vi.mock('@/lib/toast', () => ({
  toast: { failure: () => undefined, success: () => undefined },
}));

const { KeywordMeaningMatchCard, KEYWORD_MEANING_MATCH_NOT_DEPLOYED } = await import(
  '../KeywordMeaningMatchCard'
);
const { readKeywordMeaningMatch } = await import('@/services/keywordMeaningMatch.settings');

const wrap = (node: ReactNode) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      {node}
    </QueryClientProvider>
  );

const SETTING = {
  enabled: { value: true, source: 'default' as const },
  maxRules: { value: 20, source: 'default' as const, min: 1, max: 50 },
};
const toggle = () => screen.getByRole('switch', { name: 'Match rules by meaning' });
const capInput = (): HTMLInputElement =>
  screen.getByLabelText("Described rules shown to one email's analysis");
const saveButton = () => screen.getByRole('button', { name: 'Save matching by meaning' });
const URL = '/api/admin/platform/settings/drafts';

beforeEach(() => {
  puts.length = 0;
});
afterEach(() => cleanup());

describe('KeywordMeaningMatchCard', () => {
  it('shows the switch and the cap; nothing to save, no hint, until something changes', () => {
    wrap(<KeywordMeaningMatchCard setting={SETTING} />);
    expect(toggle()).toBeChecked();
    expect(capInput()).toHaveValue(20);
    expect(saveButton()).toHaveAttribute('aria-disabled', 'true');
    expect(screen.queryByText('Not saved yet')).not.toBeInTheDocument();
  });

  it('switching it off says "Not saved yet" and saves only the switch', async () => {
    wrap(<KeywordMeaningMatchCard setting={SETTING} />);
    fireEvent.click(toggle());
    expect(screen.getByText('Not saved yet')).toBeInTheDocument();
    fireEvent.click(saveButton());
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0]).toEqual({ url: URL, body: { keywordMeaningMatch: { enabled: false } } });
  });

  it('a new cap saves only the cap; switched back, the switch is not sent', async () => {
    wrap(<KeywordMeaningMatchCard setting={SETTING} />);
    fireEvent.click(toggle());
    fireEvent.click(toggle());
    fireEvent.change(capInput(), { target: { value: '8' } });
    fireEvent.click(saveButton());
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0].body).toEqual({ keywordMeaningMatch: { maxRules: 8 } });
  });

  it.each(['0', '51', '2.5', ''])('a cap of "%s" is refused before the request', (typed) => {
    wrap(<KeywordMeaningMatchCard setting={SETTING} />);
    fireEvent.change(capInput(), { target: { value: typed } });
    expect(screen.getByText('Enter a whole number from 1 to 50.')).toBeInTheDocument();
    expect(saveButton()).toHaveAttribute('aria-disabled', 'true');
  });

  it('a backend that predates the setting: the line, no controls', () => {
    wrap(<KeywordMeaningMatchCard setting={undefined} />);
    expect(screen.getByText(KEYWORD_MEANING_MATCH_NOT_DEPLOYED)).toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});

describe('readKeywordMeaningMatch', () => {
  const raw = {
    enabled: { value: false, source: 'db' },
    maxRules: { value: 12, source: 'db', min: 1, max: 50 },
  };

  it('reads the block as the backend sends it', () => {
    expect(readKeywordMeaningMatch(raw)).toEqual(raw);
  });

  it('an older or malformed block reads as absent — never half a card', () => {
    expect(readKeywordMeaningMatch(undefined)).toBeUndefined();
    expect(readKeywordMeaningMatch({ enabled: raw.enabled })).toBeUndefined();
    expect(readKeywordMeaningMatch({ maxRules: raw.maxRules })).toBeUndefined();
    expect(readKeywordMeaningMatch({ ...raw, enabled: true })).toBeUndefined();
    expect(
      readKeywordMeaningMatch({ ...raw, maxRules: { value: 12, source: 'db' } })
    ).toBeUndefined();
  });
});
