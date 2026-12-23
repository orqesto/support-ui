/**
 * The thread shows the same reply the card announced (thread signals 2026-12-22, design §3.4):
 *
 * - ONE prepared reply: the stored draft, and only while it is live. A withdrawn draft (the backend
 *   keeps it, marked `withdrawn`, so a restore can bring it back) is never offered.
 * - With a live draft, the past replies and KB matches are its SOURCES, listed under it and
 *   insertable — not alternative replies in a switcher. With none, they are offered as before (§11).
 * - With no live draft, the bubble says why it was withdrawn when a person can act on it (rule off,
 *   rule deleted, AI drafts off); after an answer or a newer email it says nothing about it.
 * - The header shows the review reason when the backend's next step is Needs review (D-9).
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { ReactNode } from 'react';
import {
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Message } from '@/types';
import { AiTabPanel } from '../AiTabPanel';
import { MessageGhostBubble } from '../MessageGhostBubble';
import { HeaderChipRow } from '../messageDetailHeader/HeaderChipRow';
import { useGhostOption } from '../messageDetail/useGhostOption';
import { ThreadScroller } from '../messageDetail/ThreadScroller';
import { useThreadEvents } from '../messageDetail/useThreadEvents';

vi.mock('@/lib/socketManager', () => ({
  getSocket: vi.fn(),
  releaseSocket: vi.fn(),
  subscribeToEvent: vi.fn(),
  unsubscribeFromEvent: vi.fn(),
}));
vi.mock('@/hooks/useAiConfigured', () => ({ useAiConfigured: () => ({ aiConfigured: true }) }));
vi.mock('@/features/settings/hooks/useAiDraftsOff', () => ({
  useAiDraftsOff: () => ({ off: false, resolved: true }),
  useRefreshAiDrafts: () => () => undefined,
}));
const PAST_REPLY = {
  messageId: 77,
  directReply: 'Sorry about the size, here is the return label.',
  similarity: 0.7,
  source: 'message',
  sender: 'Joy <j.nowak@example.net>',
};
const KB_MATCH = {
  documentationId: 3,
  documentTitle: 'Sizing guide',
  directReply: 'Our sizing guide covers this.',
  similarity: 0.8,
  source: 'documentation',
};
const similar = vi.hoisted(() => ({ rows: [] as unknown[] }));
vi.mock('@/lib/socket', () => ({
  getSocket: () => ({}),
  releaseSocket: vi.fn(),
  subscribeToEvent: vi.fn(),
  unsubscribeFromEvent: vi.fn(),
}));
vi.mock('@/services/message.service', () => ({
  messageService: {
    getSimilarResolvedMessages: () => Promise.resolve({ success: true, data: similar.rows }),
    getThreadMessages: () => Promise.resolve({ data: [] }),
  },
}));

const withClient = (ui: ReactNode) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
};

const DRAFT = { answer: 'Here is how to return it.', source: 'ai' };
const WITHDRAWN = { reason: 'rule_off', at: '2026-12-22T10:00:00Z' } as const;

let nextId = 9100;
const messageWith = (fields: Record<string, unknown>): Message =>
  ({
    id: nextId++, // the panel caches matches per conversation
    sender: 'a@b.example',
    channel: 'email',
    createdAt: '2026-12-22T09:00:00Z',
    metadata: {},
    ...fields,
  }) as unknown as Message;

beforeEach(() => {
  similar.rows = [PAST_REPLY, KB_MATCH];
});

describe('a withdrawn draft is never offered', () => {
  const withdrawn = () =>
    messageWith({
      metadata: { suggestedAnswer: { ...DRAFT, withdrawn: WITHDRAWN } },
      draftWithdrawn: WITHDRAWN,
    });

  it('the ghost bubble gets no option for it', () => {
    const message = withdrawn(); // one object: a new id per render would reset the hook forever
    const { result } = renderHook(() => useGhostOption(message, true));
    expect(result.current.ghostOption).toBeNull();
  });

  it('CONTROL: a live draft is the ghost option', () => {
    const live = messageWith({ metadata: { suggestedAnswer: DRAFT }, draftWithdrawn: null });
    const { result } = renderHook(() => useGhostOption(live, true));
    expect(result.current.ghostOption?.answer).toBe(DRAFT.answer);
  });

  it('the AI tab does not show it: the matches are offered as with no draft', async () => {
    withClient(<AiTabPanel message={withdrawn()} onGhostClick={vi.fn()} section="suggested" />);
    await screen.findByRole('group', { name: 'Suggestion source' });
    expect(screen.queryByText(DRAFT.answer)).toBeNull();
  });
});

describe('AI tab: one suggested reply, its sources under it', () => {
  it('a live draft: one reply, no switcher; past replies and KB matches listed as its sources', async () => {
    const live = messageWith({ metadata: { suggestedAnswer: DRAFT }, draftWithdrawn: null });
    withClient(<AiTabPanel message={live} onGhostClick={vi.fn()} section="suggested" />);
    const sources = await screen.findByTestId('suggested-reply-sources');
    expect(screen.queryByRole('group', { name: 'Suggestion source' })).toBeNull();
    expect(screen.getByText(DRAFT.answer)).toBeTruthy();
    expect(within(sources).getAllByRole('listitem')).toHaveLength(2);
    expect(within(sources).getByText(/return label/)).toBeTruthy();
    expect(within(sources).getByText(/sizing guide covers/)).toBeTruthy();
  });

  it('"Use in reply" inserts the draft; a source inserts its own text', async () => {
    const onGhostClick = vi.fn();
    const live = messageWith({ metadata: { suggestedAnswer: DRAFT }, draftWithdrawn: null });
    withClient(<AiTabPanel message={live} onGhostClick={onGhostClick} section="suggested" />);
    const sources = await screen.findByTestId('suggested-reply-sources');
    fireEvent.click(screen.getByRole('button', { name: 'Use in reply' }));
    expect(onGhostClick).toHaveBeenLastCalledWith(DRAFT.answer, expect.any(String), undefined);
    const kbRow = within(sources)
      .getByText(/sizing guide covers/)
      .closest('li') as HTMLElement;
    fireEvent.click(within(kbRow).getByRole('button', { name: /^Insert/ }));
    expect(onGhostClick).toHaveBeenLastCalledWith(KB_MATCH.directReply, 'documentation', undefined);
  });

  it('CONTROL — no draft: the matches are offered as replies in the switcher, as before', async () => {
    withClient(
      <AiTabPanel message={messageWith({ draftWithdrawn: null })} onGhostClick={vi.fn()} />
    );
    const group = await screen.findByRole('group', { name: 'Suggestion source' });
    expect(within(group).getAllByRole('button')).toHaveLength(2);
    expect(screen.queryByTestId('suggested-reply-sources')).toBeNull();
  });
});

describe('the bubble with no live draft says why it was withdrawn', () => {
  const bubble = (withdrawnReason?: string) =>
    withClient(
      <MessageGhostBubble
        aiLoading={false}
        ghostVisible
        ghostOption={null}
        autoReply={undefined}
        composer=""
        composerMode="reply"
        resolved={false}
        alternativeCount={0}
        onGhostClick={vi.fn()}
        onShowAlternatives={vi.fn()}
        {...({ withdrawnReason } as Record<string, unknown>)}
      />
    );

  it.each([
    ['rule_deleted', 'The rule’s reply was withdrawn: the rule was deleted.'],
    ['rule_off', 'The rule’s reply was withdrawn: the rule is off.'],
    ['drafts_off', 'The AI reply was withdrawn: AI drafts are off.'],
  ])('%s', (reason, text) => {
    bubble(reason);
    expect(screen.getByText(text)).toBeTruthy();
    expect(screen.queryByText(/No suggestion found/)).toBeNull();
  });

  it.each(['answered', 'newer_email'])('%s: nothing about a withdrawal', (reason) => {
    bubble(reason);
    expect(screen.queryByText(/withdrawn/)).toBeNull();
    expect(screen.getByText(/No suggestion found/)).toBeTruthy();
  });
});

describe('thread header: the review reason when the next step is Needs review', () => {
  const header = (fields: Record<string, unknown>) =>
    withClient(
      <HeaderChipRow
        {...({
          message: messageWith(fields),
          compact: false,
          isPhone: false,
          senderName: 'A',
          senderEmail: 'a@b.example',
          setProfileEmail: vi.fn(),
          isFiltered: false,
          currentWorkflowStatus: 'open',
          statusDisplayOptions: [{ value: 'open', label: 'Open' }],
          workflowToBeStatus: {},
          updatingStatus: false,
          holdOpen: false,
          setHoldOpen: vi.fn(),
          handleSetStatus: vi.fn(),
          slaInfo: null,
          updatingPriority: false,
          handleSetPriority: vi.fn(),
          inboxBadge: null,
          related: null,
        } as unknown as Parameters<typeof HeaderChipRow>[0])}
      />
    );

  it('a reason the card does not name: its words, in the header', () => {
    header({ nextStep: 'review', needsHumanReview: true, needsReviewReason: 'low_confidence' });
    expect(screen.getByText('Low confidence draft')).toBeTruthy();
  });

  it('no reason: "Needs review"', () => {
    header({ nextStep: 'review', needsHumanReview: true, needsReviewReason: null });
    expect(screen.getByText('Needs review')).toBeTruthy();
  });

  it('another next step: no review badge, even with a named reason stored', () => {
    header({ nextStep: null, needsHumanReview: true, needsReviewReason: 'flood' });
    expect(screen.queryByTestId(/-review$/)).toBeNull();
  });

  it('CONTROL — an older backend (no nextStep): only a named reason shows, as before', async () => {
    header({ needsHumanReview: true, needsReviewReason: 'flood' });
    await waitFor(() => expect(screen.getByTestId('header-flood-review')).toBeTruthy());
    cleanup();
    header({ needsHumanReview: true, needsReviewReason: 'low_confidence' });
    expect(screen.queryByText('Low confidence draft')).toBeNull();
  });
});

describe('end to end: the thread (useThreadEvents → ThreadScroller → bubble)', () => {
  const chain = (fields: Record<string, unknown>) => {
    const message = messageWith({ status: 'open', ...fields });
    const hook = renderHook(() => useThreadEvents(message, vi.fn(), vi.fn()));
    const scrollRef = { current: null };
    withClient(
      <ThreadScroller
        thread={hook.result.current}
        scrollPin={
          {
            threadScrollerRef: scrollRef,
            threadContentRef: scrollRef,
            markScrollIntent: vi.fn(),
          } as never
        }
        timelineData={{ timeline: [], threadDayStarts: new Set() } as never}
        panelOpen={false}
        twoColumn={false}
        mergeContext={{} as never}
        supportsRecipients={false}
        isActive
        handleReplyToMessage={vi.fn()}
        attachmentsByMessageId={new Map()}
        handleOpenAttachment={vi.fn()}
        handleOpenInlineImage={vi.fn()}
        aiLoading={false}
        ghostVisible
        ghostOption={null}
        autoReply={undefined}
        composer=""
        composerMode="reply"
        message={message}
        alternativeCount={0}
        handleGhostClick={vi.fn()}
        setTab={vi.fn()}
        setPanelOpen={vi.fn()}
      />
    );
    return hook;
  };

  it('a deleted rule’s reply: the thread says so', () => {
    chain({
      metadata: {
        suggestedAnswer: { ...DRAFT, withdrawn: { ...WITHDRAWN, reason: 'rule_deleted' } },
      },
      draftWithdrawn: { ...WITHDRAWN, reason: 'rule_deleted' },
    });
    expect(screen.getByText('The rule’s reply was withdrawn: the rule was deleted.')).toBeTruthy();
  });

  it('served: a draft naming an earlier email is not held back while the events load', () => {
    const hook = chain({
      metadata: { suggestedAnswer: { ...DRAFT, answersEventId: 1 } },
      draftWithdrawn: null,
    });
    expect(hook.result.current.storedDraft).toEqual({ draftHidden: false, pending: false });
  });

  it('CONTROL — an older backend: the same draft is held back while the events load', () => {
    const hook = chain({ metadata: { suggestedAnswer: { ...DRAFT, answersEventId: 1 } } });
    expect(hook.result.current.storedDraft.pending).toBe(true);
  });
});
