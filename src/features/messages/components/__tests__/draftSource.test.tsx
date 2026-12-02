/** The draft card's source: "Docs" opens the document, "Show source" its parts. Invented data. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';

const get = vi.fn<(url: string) => Promise<{ data: unknown }>>();
vi.mock('@/lib/api-client', () => ({ apiClient: { get: (url: string) => get(url) } }));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock('@/components/shared/TranslateButton', () => ({ TranslateButton: () => null }));

import { MessageGhostBubble } from '../MessageGhostBubble';
import { toGhostOption, type SuggestedAnswerMeta } from '../messageDetailConstants';

const onGhostClick = vi.fn();
const DRAFT: SuggestedAnswerMeta = {
  answer: 'Abrimos hasta las seis.',
  source: 'documentation',
  sourceDocumentId: 12,
  referencedChunks: [31, 30],
};
const PARTS = [
  { id: 31, content: 'Open until six.', title: 'Hours', replaced: true },
  { id: 30, content: 'Closed on Sundays.', title: 'Sundays', replaced: false },
];
const card = (stored: SuggestedAnswerMeta) => (
  <MessageGhostBubble
    aiLoading={false}
    ghostVisible
    ghostOption={toGhostOption(stored)}
    autoReply={undefined}
    composer=""
    composerMode="reply"
    resolved={false}
    alternativeCount={0}
    onGhostClick={onGhostClick}
    onShowAlternatives={() => undefined}
  />
);
const show = (stored: SuggestedAnswerMeta) => render(card(stored));

beforeEach(() => {
  get.mockReset();
  onGhostClick.mockReset();
});
afterEach(cleanup);

describe('the draft source', () => {
  it('"Docs" opens the document at the first part used, in a new tab, and inserts nothing', () => {
    show(DRAFT);
    const link = screen.getByRole('link', { name: 'Docs' });
    expect(link.getAttribute('href')).toBe(
      '/knowledge-base?docId=12&open=1&chunkId=31#documentation'
    );
    expect(link.getAttribute('target')).toBe('_blank');
    fireEvent.click(link);
    const heard = vi.fn();
    document.addEventListener('keydown', heard);
    fireEvent.keyDown(link, { key: 'Enter' });
    fireEvent.keyDown(screen.getByRole('button', { name: 'Show source' }), { key: 'r' });
    document.removeEventListener('keydown', heard);
    // The thread's shortcuts still hear them.
    expect(heard).toHaveBeenCalledTimes(2);
    expect(onGhostClick).not.toHaveBeenCalled();
  });

  it('nothing is loaded until asked; then only the parts used, in their order, never inserted', async () => {
    get.mockResolvedValue({ data: PARTS });
    show(DRAFT);
    expect(get).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Show source' }));
    await screen.findByText('Open until six.');
    expect(get).toHaveBeenCalledWith('/api/documentation/parts?ids=31,30');
    expect([...document.querySelectorAll('blockquote')].map((quote) => quote.textContent)).toEqual([
      'Hours (text from before the document changed)Open until six.',
      'SundaysClosed on Sundays.',
    ]);
    expect(screen.getByText(/not a translation of the draft/)).toBeTruthy();
    expect(screen.queryByText(/more part/)).toBeNull();
    fireEvent.click(screen.getByText('Open until six.'));
    expect(onGhostClick).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Hide source' }));
    expect(screen.queryByText('Open until six.')).toBeNull();
  });

  it('says how many parts cannot be shown', async () => {
    get.mockResolvedValue({ data: [PARTS[0]] });
    show({ ...DRAFT, referencedChunks: [31, 900] });
    fireEvent.click(screen.getByRole('button', { name: 'Show source' }));
    await screen.findByText(/1 more part was given to the AI/);
  });

  it('asks in groups of 20, the most the backend takes', async () => {
    get.mockResolvedValue({ data: [] });
    show({ ...DRAFT, referencedChunks: Array.from({ length: 21 }, (_id, index) => index + 1) });
    fireEvent.click(screen.getByRole('button', { name: 'Show source' }));
    await screen.findByText(/are no longer stored/);
    const asked = get.mock.calls
      .map(([url]) => String(url))
      .filter((url) => url.includes('/parts'));
    expect(asked.map((url) => url.split('ids=')[1].split(',').length)).toEqual([20, 1]);
  });

  it('says it when none is found, and when the document cannot be read', async () => {
    get.mockResolvedValueOnce({ data: [] }).mockRejectedValueOnce(new Error('404'));
    const view = show(DRAFT);
    fireEvent.click(screen.getByRole('button', { name: 'Show source' }));
    await screen.findByText(/are no longer stored/);
    view.rerender(card({ ...DRAFT, answer: 'Otra respuesta.' }));
    fireEvent.click(screen.getByRole('button', { name: 'Show source' }));
    await screen.findByText(/could not be loaded/);
  });

  it('a late answer for the earlier document is dropped', async () => {
    let late: (value: { data: unknown }) => void = () => undefined;
    get.mockReturnValueOnce(new Promise((resolve) => (late = resolve)));
    get.mockResolvedValueOnce({ data: [{ id: 40, content: 'New document.' }] });
    const view = show(DRAFT);
    fireEvent.click(screen.getByRole('button', { name: 'Show source' }));
    view.rerender(card({ ...DRAFT, referencedChunks: [40] }));
    await screen.findByText('New document.');
    await act(async () => {
      late({ data: PARTS });
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(screen.queryByText('Open until six.')).toBeNull();
    expect(screen.getByText('New document.')).toBeTruthy();
  });

  it('ending a text selection on the card inserts nothing; a plain click does', () => {
    show(DRAFT);
    const text = screen.getByText(DRAFT.answer, { exact: false });
    const selected = vi
      .spyOn(window, 'getSelection')
      .mockReturnValue({ toString: () => 'hasta', anchorNode: text } as unknown as Selection);
    fireEvent.click(text);
    expect(onGhostClick).not.toHaveBeenCalled();
    selected.mockRestore();
    fireEvent.click(text);
    expect(onGhostClick).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['an older draft with chunk ids only', { ...DRAFT, sourceDocumentId: undefined }],
    ['a knowledge-base draft', { ...DRAFT, source: 'knowledge_base' }],
  ])('%s: no link and no source', (_name, stored) => {
    show(stored);
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Show source' })).toBeNull();
  });

  it('a document without parts: the link only', () => {
    show({ ...DRAFT, referencedChunks: undefined });
    expect(screen.getByRole('link').getAttribute('href')).toBe(
      '/knowledge-base?docId=12&open=1#documentation'
    );
    expect(screen.queryByRole('button', { name: 'Show source' })).toBeNull();
  });
});
