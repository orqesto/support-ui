import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/**
 * Only on Cc of an email that asks nothing of us: the backend answers the suggested-answer call
 * with search results and `reason: 'not-asked-of-us'`. The dialog says why no reply was written
 * and adds no "not covered by the knowledge base" line.
 */

const getSuggestedAnswer = vi.fn<(...args: unknown[]) => Promise<unknown>>();
vi.mock('@/services/message.service', () => ({
  messageService: { getSuggestedAnswer: (...args: unknown[]) => getSuggestedAnswer(...args) },
}));
vi.mock('@/hooks/useTranslation', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  useSupportedLanguages: () => ({ languages: [], fetchLanguages: () => Promise.resolve() }),
}));
vi.mock('@/components/ui/Select', () => ({ Select: () => null }));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), info: vi.fn() } }));

import { SimilarMessagesDialog } from '../SimilarMessagesDialog';

const respond = (extra: Record<string, unknown>) =>
  getSuggestedAnswer.mockResolvedValue({
    success: true,
    data: {
      mode: 'search-results',
      sources: [
        {
          type: 'knowledge_base',
          id: 7,
          title: 'Password reset',
          content: 'How do I reset my password?',
          answer: 'You can reset your password from the login page.',
          similarity: 0.9,
        },
      ],
      searchPerformed: { documentation: true, tickets: true, messages: true },
      ...extra,
    },
  });

const renderDialog = () =>
  render(
    <MemoryRouter>
      <SimilarMessagesDialog messageId={3} open onClose={() => {}} onSelectAnswer={() => {}} />
    </MemoryRouter>
  );

beforeEach(() => vi.clearAllMocks());

describe('SimilarMessagesDialog — not asked of us', () => {
  it('NO_ANSWER_COPY entry shown, no not-covered line', async () => {
    respond({ reason: 'not-asked-of-us', notCovered: ['something'] });
    renderDialog();
    expect(await screen.findByText(/only copied on this email/)).toBeInTheDocument();
    expect(screen.getByText(/nothing in it is asked of us/)).toBeInTheDocument();
    expect(screen.queryByText(/doesn't answer/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Not covered/)).not.toBeInTheDocument();
  });

  it('control: an unknown reason falls back to the default copy', async () => {
    respond({ reason: 'some-future-reason' });
    renderDialog();
    expect(await screen.findByText('No reply was drafted for this message.')).toBeInTheDocument();
    expect(screen.queryByText(/only copied/)).not.toBeInTheDocument();
  });
});

describe('SimilarMessagesDialog — Cc-only draft warning', () => {
  const aiDraft = (aiResponse: Record<string, unknown>) =>
    respond({
      mode: 'ai-generated',
      aiResponse: { text: 'Draft text', confidence: 0.8, provider: 'p', ...aiResponse },
    });

  it('shows the warning when the press result carries ccCheck', async () => {
    aiDraft({ ccCheck: 'asked' });
    renderDialog();
    expect(await screen.findByTestId('cc-only-warning')).toHaveTextContent(
      "You're only in Cc — check this is for us"
    );
  });

  it('control: no ccCheck, no warning', async () => {
    aiDraft({});
    renderDialog();
    expect((await screen.findAllByText(/Draft text/)).length).toBeGreaterThan(0);
    expect(screen.queryByTestId('cc-only-warning')).not.toBeInTheDocument();
    expect(screen.queryByTestId('file-absence-warning')).not.toBeInTheDocument();
  });

  it('shows the attached-file warning when the press result carries fileAbsenceWarning', async () => {
    aiDraft({ fileAbsenceWarning: true });
    renderDialog();
    expect(await screen.findByTestId('file-absence-warning')).toHaveTextContent('This draft says something is missing from the attached file; check the file before sending.');
  });
});
