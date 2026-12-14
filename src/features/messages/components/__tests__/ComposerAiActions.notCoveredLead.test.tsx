import { useState } from 'react';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';

/**
 * The lead of the "not covered" line follows the LAST press (draftCoverage.ts notCoveredLead): a
 * press with topics but no text must not keep the "Also not in the knowledge base" lead of an
 * earlier press that the answer check judged as answering.
 */
const composeReply = vi.fn<
  (...args: unknown[]) => Promise<{
    data: { text: string | null; notCovered?: string[]; coverage?: string };
  }>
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

const Host = () => {
  const [composer, setComposer] = useState('<p></p>');
  return (
    <ComposerAiActions
      messageId={42}
      composer={composer}
      setComposer={setComposer}
      onApplied={vi.fn()}
      onBusyChange={vi.fn()}
    />
  );
};

const pressDraft = () => fireEvent.click(screen.getByRole('button', { name: /AI draft|Drafting/ }));

describe('ComposerAiActions — the not-covered lead follows the last press', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(cleanup);

  it('a covered press, then a press with topics and no text, reads "Not covered"', async () => {
    composeReply.mockResolvedValueOnce({
      data: { text: 'Yes, we ship there.', coverage: 'covered', notCovered: ['why'] },
    });
    render(<Host />);
    pressDraft();
    expect(await screen.findByTestId('ai-draft-not-covered')).toHaveTextContent(
      'Also not in the knowledge base: why'
    );

    composeReply.mockResolvedValueOnce({ data: { text: null, notCovered: ['pickup point'] } });
    pressDraft();
    await waitFor(() =>
      expect(screen.getByTestId('ai-draft-not-covered')).toHaveTextContent(
        'Not covered by the knowledge base: pickup point'
      )
    );
  });
});
