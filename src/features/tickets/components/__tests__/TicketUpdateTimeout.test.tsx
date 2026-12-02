/**
 * "Generate with AI" on a ticket: a 504 AI_TIMEOUT says "The AI took too long to answer", and AI
 * refusals read in the viewer's words, as on a thread. An older backend's generic 500 keeps the
 * message the page showed before.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { apiError } from '@/test/apiError';
import { getApiErrorMessage } from '@/lib/errorMessages';

let failure: Error = new Error('unset');
vi.mock('../../services/ticketReplies.service', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ticketRepliesService: { composeUpdate: () => Promise.reject(failure) },
}));
let admin = false;
vi.mock('@/hooks/useIsWorkspaceAdmin', () => ({ useIsWorkspaceAdmin: () => admin }));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn() } }));

const { useGenerateTicketUpdate } = await import('../TicketUpdateAssist');

const generate = async () => {
  const setError = vi.fn<(text: string | null) => void>();
  const { result } = renderHook(() =>
    useGenerateTicketUpdate({
      ticketId: 7,
      currentTicket: { current: 7 },
      draft: '',
      blank: true,
      setComposing: vi.fn(),
      setError,
      setNotice: vi.fn(),
      apply: vi.fn(),
    })
  );
  await act(() => result.current());
  return setError.mock.calls.at(-1)?.[0];
};

beforeEach(() => {
  admin = false;
});

describe('ticket "Generate with AI" — errors', () => {
  it('504 AI_TIMEOUT: the timeout sentence, for an agent and an admin', async () => {
    failure = (await apiError(504, {
      success: false,
      error: 'The AI took too long to answer. Try again in a moment.',
      code: 'AI_TIMEOUT',
    })) as Error;
    expect(await generate()).toBe('The AI took too long to answer. Try again in a moment.');
    admin = true;
    expect(await generate()).toBe('The AI took too long to answer. Try again in a moment.');
  });

  it("an AI refusal reads in the viewer's words (an agent is never offered buying)", async () => {
    failure = (await apiError(402, {
      code: 'AI_BUDGET_PAUSED',
      error: "This period's AI messages are used up. Buying more messages or upgrading adds to it.",
    })) as Error;
    expect(await generate()).toMatch(/Ask your admin/);
  });

  it("CONTROL: an older backend's generic 500 shows what it did before", async () => {
    failure = (await apiError(500, { success: false, error: 'Internal error' })) as Error;
    expect(await generate()).toBe(
      getApiErrorMessage(failure) ?? 'The update could not be drafted.'
    );
  });
});
