/**
 * Platform Defaults → AI drafts read attached files (BE 2026-12-21, `ai.draft_file_text`): the
 * switch and three numbers are saved with a PARTIAL PUT /settings/drafts `{ draftFileText }` —
 * only what changed, the bounds the server sent enforced before the request. A backend that
 * predates it: the card says so. A refused save keeps what the admin typed.
 */
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const puts: { url: string; body: unknown }[] = [];
let refuse = false;
const failures: string[] = [];
vi.mock('@/lib/api-client', () => ({
  apiClient: {
    put: (url: string, body: unknown) => {
      puts.push({ url, body });
      return refuse
        ? Promise.reject(new Error('Request failed with status code 400'))
        : Promise.resolve({ data: { success: true } });
    },
    get: () => Promise.resolve({ data: { success: true, data: {} } }),
  },
}));
vi.mock('@/lib/toast', () => ({
  toast: {
    failure: (scope: string) => {
      failures.push(scope);
    },
    success: () => undefined,
  },
}));

const { DraftFileTextCard, DRAFT_FILE_TEXT_NOT_DEPLOYED } = await import('../DraftFileTextCard');
const { readDraftFileText } = await import('@/services/draftFileText.settings');
const { normalizeDrafts } = await import('@/services/platformSettings.service');

const wrap = (node: ReactNode) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      {node}
    </QueryClientProvider>
  );

/** The block exactly as GET /platform/settings answers it under `drafts` (describeDraftFileText). */
const RAW = {
  enabled: { value: true, source: 'default' },
  waitSeconds: { value: 300, source: 'default', min: 0, max: 900 },
  chatWaitSeconds: { value: 20, source: 'db', min: 0, max: 60 },
  longFileRankMs: { value: 5000, source: 'default', min: 0, max: 30000 },
};
const SETTING = readDraftFileText(RAW)!;

const toggle = () => screen.getByRole('switch', { name: 'AI drafts read attached files' });
const waitInput = (): HTMLInputElement =>
  screen.getByLabelText('Stored draft waits for a file still being read (seconds)');
const chatInput = (): HTMLInputElement =>
  screen.getByLabelText('Chat bot waits for a file still being read (seconds)');
const rankInput = (): HTMLInputElement =>
  screen.getByLabelText('Time to pick the parts of a long file (milliseconds)');
const saveButton = () => screen.getByRole('button', { name: 'Save file reading' });
const URL = '/api/admin/platform/settings/drafts';

beforeEach(() => {
  puts.length = 0;
  failures.length = 0;
  refuse = false;
});
afterEach(() => cleanup());

describe('DraftFileTextCard', () => {
  it('loads the current values with their bounds; nothing to save until something changes', () => {
    wrap(<DraftFileTextCard setting={SETTING} />);
    expect(toggle()).toBeChecked();
    expect(waitInput()).toHaveValue(300);
    expect(chatInput()).toHaveValue(20);
    expect(rankInput()).toHaveValue(5000);
    expect(screen.getByText(/Allowed 0 to 900\./)).toBeInTheDocument();
    expect(screen.getByText(/Allowed 0 to 60\./)).toBeInTheDocument();
    expect(screen.getByText(/Allowed 0 to 30,000\./)).toBeInTheDocument();
    expect(saveButton()).toHaveAttribute('aria-disabled', 'true');
    expect(screen.queryByText('Not saved yet')).not.toBeInTheDocument();
  });

  it('switching it off says "Not saved yet" and saves only the switch', async () => {
    wrap(<DraftFileTextCard setting={SETTING} />);
    fireEvent.click(toggle());
    expect(toggle()).not.toBeChecked();
    expect(screen.getByText('Not saved yet')).toBeInTheDocument();
    fireEvent.click(saveButton());
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0]).toEqual({ url: URL, body: { draftFileText: { enabled: false } } });
  });

  it('valid numbers save only the changed ones, the bounds included', async () => {
    wrap(<DraftFileTextCard setting={SETTING} />);
    fireEvent.change(waitInput(), { target: { value: '0' } });
    fireEvent.change(chatInput(), { target: { value: '20' } });
    fireEvent.change(rankInput(), { target: { value: '30000' } });
    fireEvent.click(saveButton());
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0].body).toEqual({ draftFileText: { waitSeconds: 0, longFileRankMs: 30000 } });
    await waitFor(() => expect(screen.queryByText('Not saved yet')).not.toBeInTheDocument());
  });

  it.each([
    ['stored-draft wait', waitInput, '901', 'Enter a whole number from 0 to 900.'],
    ['stored-draft wait', waitInput, '-1', 'Enter a whole number from 0 to 900.'],
    ['chat wait', chatInput, '61', 'Enter a whole number from 0 to 60.'],
    ['chat wait', chatInput, '2.5', 'Enter a whole number from 0 to 60.'],
    ['long-file limit', rankInput, '30001', 'Enter a whole number from 0 to 30,000.'],
    ['long-file limit', rankInput, '', 'Enter a whole number from 0 to 30,000.'],
  ])('a %s of "%s" is refused before the request', (_name, input, typed, message) => {
    wrap(<DraftFileTextCard setting={SETTING} />);
    fireEvent.change(input(), { target: { value: typed } });
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(saveButton()).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(saveButton());
    expect(puts).toHaveLength(0);
  });

  it('one field out of bounds blocks the save of the others too', () => {
    wrap(<DraftFileTextCard setting={SETTING} />);
    fireEvent.click(toggle());
    fireEvent.change(chatInput(), { target: { value: '99' } });
    expect(saveButton()).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(saveButton());
    expect(puts).toHaveLength(0);
  });

  it('a save the backend refuses says so and keeps what was typed', async () => {
    refuse = true;
    wrap(<DraftFileTextCard setting={SETTING} />);
    fireEvent.change(waitInput(), { target: { value: '120' } });
    fireEvent.click(saveButton());
    await waitFor(() => expect(failures).toEqual(['save the AI draft settings']));
    expect(waitInput()).toHaveValue(120);
    expect(screen.getByText('Not saved yet')).toBeInTheDocument();
    expect(saveButton()).not.toHaveAttribute('aria-disabled', 'true');
  });

  it('a backend that predates the setting: the line, no controls', () => {
    wrap(<DraftFileTextCard setting={undefined} />);
    expect(screen.getByText(DRAFT_FILE_TEXT_NOT_DEPLOYED)).toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});

describe('readDraftFileText', () => {
  it('reads the block as the backend sends it', () => {
    expect(readDraftFileText(RAW)).toEqual(RAW);
  });

  it('an older or malformed block reads as absent — never half a card', () => {
    expect(readDraftFileText(undefined)).toBeUndefined();
    expect(readDraftFileText({ ...RAW, enabled: true })).toBeUndefined();
    expect(readDraftFileText({ ...RAW, waitSeconds: undefined })).toBeUndefined();
    expect(
      readDraftFileText({ ...RAW, longFileRankMs: { value: 5000, source: 'db' } })
    ).toBeUndefined();
  });

  it('GET drafts carries it through normalizeDrafts', () => {
    const drafts = normalizeDrafts({
      kbOnlyDraftMinSimilarity: { value: 0.85, source: 'default', min: 0.7, max: 0.99 },
      suggestionPipelineTimeoutMs: { value: 60000, source: 'default', min: 30000, max: 180000 },
      draftFileText: RAW,
    });
    expect(drafts?.draftFileText).toEqual(RAW);
  });
});
