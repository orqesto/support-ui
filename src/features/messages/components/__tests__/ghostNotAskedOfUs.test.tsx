/**
 * The Cc ghost line, end to end: the served marker kind goes through readNoReplyMarker →
 * useNoReplyNote → useThreadEvents → ThreadScroller → MessageGhostBubble. Without the kind the
 * thanks line is unchanged.
 */
import { describe, expect, it, vi } from 'vitest';
import { render, renderHook, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { ThreadScroller } from '../messageDetail/ThreadScroller';
import { useThreadEvents } from '../messageDetail/useThreadEvents';
import { messageService } from '@/services/message.service';
import type { Message } from '@/types';

vi.mock('@/lib/socket', () => ({
  getSocket: () => ({}),
  releaseSocket: vi.fn(),
  subscribeToEvent: vi.fn(),
  unsubscribeFromEvent: vi.fn(),
}));

const CC_LINE =
  'No reply needed — our team was only copied and nothing was asked of us. To reply anyway, type what you want to say and press AI draft.';
const THANKS_LINE =
  'No reply needed — the customer only thanked or confirmed. To reply anyway, type what you want to say and press AI draft.';

const conversation = (noReplyNeeded: Record<string, unknown>) =>
  ({
    id: 41,
    channel: 'email',
    status: 'open',
    metadata: { noReplyNeeded },
  }) as unknown as Message;

const renderChain = (noReplyNeeded: Record<string, unknown>, ghost: unknown = null) => {
  vi.spyOn(messageService, 'getThreadMessages').mockResolvedValue({
    data: [],
  } as unknown as Awaited<ReturnType<typeof messageService.getThreadMessages>>);
  const message = conversation(noReplyNeeded);
  const hook = renderHook(() => useThreadEvents(message, vi.fn(), vi.fn()));
  const scrollRef = { current: null };
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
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
          ghostOption={ghost as never}
          autoReply={undefined}
          composer=""
          composerMode="reply"
          message={message}
          alternativeCount={0}
          handleGhostClick={vi.fn()}
          setTab={vi.fn()}
          setPanelOpen={vi.fn()}
        />
      </MemoryRouter>
    </QueryClientProvider>
  );
};

describe('ghost — only on Cc, nothing asked of us', () => {
  it('shows the Cc line for kind not_asked_of_us', () => {
    renderChain({ eventId: 2, kind: 'not_asked_of_us' });
    expect(screen.getByText(CC_LINE)).toBeInTheDocument();
    expect(screen.queryByText(THANKS_LINE)).not.toBeInTheDocument();
  });

  it('thanks copy unchanged without a kind', () => {
    renderChain({ eventId: 2 });
    expect(screen.getByText(THANKS_LINE)).toBeInTheDocument();
    expect(screen.queryByText(CC_LINE)).not.toBeInTheDocument();
  });

  it('an unknown kind reads as thanks', () => {
    renderChain({ eventId: 2, kind: 'something_new' });
    expect(screen.getByText(THANKS_LINE)).toBeInTheDocument();
  });
});

describe('ghost bubble — only on Cc, the draft warns', () => {
  const WARNING = "You're only in Cc — check this is for us";
  const draft = { answer: 'Hi there', label: 'AI', type: 'similar' };
  it('shows the warning when the draft carries ccCheck', () => {
    renderChain({}, { ...draft, ccCheck: 'unchecked' });
    expect(screen.getByTestId('cc-only-warning')).toHaveTextContent(WARNING);
  });
  it('control: no ccCheck, no warning', () => {
    renderChain({}, draft);
    expect(screen.getByText('Hi there')).toBeInTheDocument();
    expect(screen.queryByTestId('cc-only-warning')).not.toBeInTheDocument();
  });
  it('shows the attached-file warning when the draft carries fileAbsenceWarning', () => {
    renderChain({}, { ...draft, fileAbsenceWarning: true });
    expect(screen.getByTestId('file-absence-warning')).toHaveTextContent('This draft says something is missing from the attached file; check the file before sending.');
  });
  it('control: no fileAbsenceWarning, no attached-file warning', () => {
    renderChain({}, draft);
    expect(screen.queryByTestId('file-absence-warning')).not.toBeInTheDocument();
  });
});
