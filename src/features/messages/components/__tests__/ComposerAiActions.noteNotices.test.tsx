import { useState } from 'react';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';

const composeReply =
  vi.fn<
    (...args: unknown[]) => Promise<{ data: { text: string | null } & Record<string, unknown> }>
  >();
vi.mock('@/services/message.service', () => ({
  messageService: { composeReply: (...args: unknown[]) => composeReply(...args) },
}));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), info: vi.fn() } }));
vi.mock('@/hooks/useAiConfigured', () => ({
  useAiConfigured: () => ({ aiConfigured: true, isLoading: false }),
}));
vi.mock('@/features/settings/hooks/useAiDraftsOff', () => ({
  useAiDraftsOff: () => ({ off: false, resolved: true }),
  useRefreshAiDrafts: () => vi.fn(),
}));

import { ComposerAiActions } from '@/features/messages/components/ComposerAiActions';

const onApplied = vi.fn();
const Host = ({ initial }: { initial: string }) => {
  const [composer, setComposer] = useState(initial);
  return (
    <ComposerAiActions
      messageId={42}
      composer={composer}
      setComposer={setComposer}
      onApplied={onApplied}
    />
  );
};
const pressDraft = () => fireEvent.click(screen.getByRole('button', { name: /AI draft|Drafting/ }));

beforeEach(() => {
  vi.clearAllMocks();
  composeReply.mockReset();
});
afterEach(cleanup);

describe('ComposerAiActions: what the draft says about the agent note', () => {
  describe('what the draft says about the agent note', () => {
    const NOTE = '<p>Refund approved. Do not mention the audit.</p>';
    const guided = (data: Record<string, unknown>) =>
      composeReply.mockResolvedValue({ data: { text: 'Your refund is approved.', ...data } });

    it('shows left-out line with the first item and a count, expandable by keyboard', async () => {
      guided({
        noteCheck: 'split',
        leftOut: ['Do not mention the audit', 'Customer is on a trial', 'Escalated twice'],
      });
      render(<Host initial={NOTE} />);
      pressDraft();
      const line = await screen.findByTestId('ai-draft-left-out');
      expect(line).toHaveTextContent('Left out as internal: Do not mention the audit +2 more');
      const toggle = screen.getByRole('button', { name: /Left out as internal/ });
      expect(toggle).toHaveAttribute('aria-expanded', 'false');
      fireEvent.click(toggle);
      expect(toggle).toHaveAttribute('aria-expanded', 'true');
      expect(line).toHaveTextContent('Customer is on a trial');
      expect(line).toHaveTextContent('Escalated twice');
      expect(screen.queryByTestId('ai-draft-note-unchecked')).not.toBeInTheDocument();
    });

    it('a single left-out item has no toggle', async () => {
      guided({ noteCheck: 'split', leftOut: ['Do not mention the audit'] });
      render(<Host initial={NOTE} />);
      pressDraft();
      expect(await screen.findByTestId('ai-draft-left-out')).toHaveTextContent(
        'Left out as internal: Do not mention the audit'
      );
      expect(screen.queryByRole('button', { name: /Left out as internal/ })).toBeNull();
    });

    it('shows unchecked warning when a note was sent', async () => {
      guided({ noteCheck: 'unchecked', leftOut: [] });
      render(<Host initial={NOTE} />);
      pressDraft();
      expect(await screen.findByTestId('ai-draft-note-unchecked')).toHaveTextContent(
        'Could not check your note for internal parts — read the draft before sending.'
      );
      expect(screen.queryByTestId('ai-draft-left-out')).not.toBeInTheDocument();
    });

    it('no unchecked warning when the note was empty or whitespace', async () => {
      guided({ noteCheck: 'unchecked', leftOut: [] });
      render(<Host initial="<p> </p>" />);
      pressDraft();
      await waitFor(() => expect(onApplied).toHaveBeenCalled());
      expect(screen.queryByTestId('ai-draft-note-unchecked')).not.toBeInTheDocument();
    });

    it('shows leak warning', async () => {
      guided({ noteCheck: 'split', leftOut: [], leakWarning: true });
      render(<Host initial={NOTE} />);
      pressDraft();
      expect(await screen.findByTestId('ai-draft-leak-warning')).toHaveTextContent(
        "This draft may still mention something from your note's background — check it before sending."
      );
    });

    it('leakWarning false is the same as absent', async () => {
      guided({ noteCheck: 'split', leftOut: [], leakWarning: false });
      render(<Host initial={NOTE} />);
      pressDraft();
      await waitFor(() => expect(onApplied).toHaveBeenCalled());
      expect(screen.queryByTestId('ai-draft-leak-warning')).not.toBeInTheDocument();
    });

    it('nothing new for a generate press', async () => {
      guided({});
      render(<Host initial="<p></p>" />);
      pressDraft();
      await waitFor(() => expect(onApplied).toHaveBeenCalled());
      for (const id of ['ai-draft-left-out', 'ai-draft-note-unchecked', 'ai-draft-leak-warning']) {
        expect(screen.queryByTestId(id)).not.toBeInTheDocument();
      }
    });

    it('undo takes the notices away with the draft', async () => {
      guided({ noteCheck: 'split', leftOut: ['Do not mention the audit'], leakWarning: true });
      render(<Host initial={NOTE} />);
      pressDraft();
      await screen.findByTestId('ai-draft-left-out');
      fireEvent.click(screen.getByRole('button', { name: /undo/ }));
      expect(screen.queryByTestId('ai-draft-left-out')).not.toBeInTheDocument();
      expect(screen.queryByTestId('ai-draft-leak-warning')).not.toBeInTheDocument();
    });
  });

  describe('a draft that only says the attached file lacks something (fileAbsenceWarning)', () => {
    const generate = (data: Record<string, unknown>) =>
      composeReply.mockResolvedValue({ data: { text: 'The list is not shown here.', ...data } });

    it('shows the warning on a generate press; undo takes it away', async () => {
      generate({ fileAbsenceWarning: true });
      render(<Host initial="<p></p>" />);
      pressDraft();
      expect(await screen.findByTestId('file-absence-warning')).toHaveTextContent('This draft says something is missing from the attached file; check the file before sending.');
      fireEvent.click(screen.getByRole('button', { name: /undo/ }));
      expect(screen.queryByTestId('file-absence-warning')).not.toBeInTheDocument();
    });

    it('control: no field (or false), no warning', async () => {
      generate({ fileAbsenceWarning: false });
      render(<Host initial="<p></p>" />);
      pressDraft();
      await waitFor(() => expect(onApplied).toHaveBeenCalled());
      expect(screen.queryByTestId('file-absence-warning')).not.toBeInTheDocument();
    });
  });
});
