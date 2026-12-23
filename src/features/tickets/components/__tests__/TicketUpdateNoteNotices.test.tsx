/**
 * "Generate with AI" on a ticket: what the draft says about the agent's note (left out, unchecked,
 * leak warning) is read off the compose-update answer; a blank box never gets the "unchecked" one.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

let answer: Record<string, unknown> = {};
vi.mock('../../services/ticketReplies.service', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ticketRepliesService: { composeUpdate: () => Promise.resolve(answer) },
}));
vi.mock('@/hooks/useIsWorkspaceAdmin', () => ({ useIsWorkspaceAdmin: () => false }));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn() } }));

const { draftTicketUpdate } = await import('../TicketUpdateAssist');
const { AiDraftNoteNotices } = await import('@/components/shared/AiDraftNoteNotices');

const base = { text: 'We are fixing it.', sources: [] };
const draftWith = async (extra: Record<string, unknown>, draft: string, blank: boolean) => {
  answer = { ...base, ...extra };
  const result = await draftTicketUpdate(7, draft, blank);
  if ('notice' in result) throw new Error('expected a draft');
  return result.note;
};

describe('ticket update note notices', () => {
  it('shows left-out line, unchecked and leak warning from a guided answer', async () => {
    const note = await draftWith(
      {
        noteCheck: 'split',
        leftOut: ['Vendor is at fault', 'Do not name them'],
        leakWarning: true,
      },
      '<p>The vendor is at fault, fixing it.</p>',
      false
    );
    render(<AiDraftNoteNotices info={note} />);
    expect(screen.getByTestId('ai-draft-left-out')).toHaveTextContent(
      'Left out as internal: Vendor is at fault +1 more'
    );
    expect(screen.getByTestId('ai-draft-leak-warning')).toBeInTheDocument();
  });

  it('unchecked warning when a note was sent', async () => {
    const note = await draftWith(
      { noteCheck: 'unchecked', leftOut: [] },
      '<p>Fixing it.</p>',
      false
    );
    render(<AiDraftNoteNotices info={note} />);
    expect(screen.getByTestId('ai-draft-note-unchecked')).toBeInTheDocument();
  });

  it('no unchecked warning for a blank box (generate press)', async () => {
    const note = await draftWith({ noteCheck: 'unchecked', leftOut: [] }, '', true);
    expect(note).toBeNull();
  });

  it('control: an older backend answer adds nothing', async () => {
    expect(await draftWith({}, '<p>Fixing it.</p>', false)).toBeNull();
  });

  it('fileAbsenceWarning on the answer ⇒ the draft carries it; absent ⇒ not', async () => {
    answer = { ...base, fileAbsenceWarning: true };
    const warned = await draftTicketUpdate(7, '', true);
    expect(warned).toMatchObject({ fileWarning: true });
    answer = { ...base };
    expect(await draftTicketUpdate(7, '', true)).toMatchObject({ fileWarning: false });
  });
});
