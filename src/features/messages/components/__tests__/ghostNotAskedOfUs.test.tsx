/**
 * The Cc ghost line, end to end: the served marker kind goes through readNoReplyMarker →
 * useNoReplyNote → useThreadEvents → ThreadScroller → MessageGhostBubble. Without the kind the
 * thanks line is unchanged.
 */
import { describe, expect, it, vi } from 'vitest';
import { render, renderHook, screen } from '@testing-library/react';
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

const renderChain = (noReplyNeeded: Record<string, unknown>) => {
  vi.spyOn(messageService, 'getThreadMessages').mockResolvedValue({
    data: [],
  } as unknown as Awaited<ReturnType<typeof messageService.getThreadMessages>>);
  const message = conversation(noReplyNeeded);
  const hook = renderHook(() => useThreadEvents(message, vi.fn(), vi.fn()));
  const scrollRef = { current: null };
  render(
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
};

describe('ghost — only on Cc, nothing asked of us', () => {
  it('shows the Cc line for kind not_asked_of_us', () => {
    renderChain({ eventId: 2, kind: 'not_asked_of_us' });
    expect(screen.getByText(CC_LINE)).toBeInTheDocument();
    expect(screen.queryByText(THANKS_LINE)).not.toBeInTheDocument();
  });

  it('thanks copy unchanged without a kind, or with an unknown one', () => {
    renderChain({ eventId: 2 });
    expect(screen.getByText(THANKS_LINE)).toBeInTheDocument();
    expect(screen.queryByText(CC_LINE)).not.toBeInTheDocument();
  });

  it('an unknown kind reads as thanks', () => {
    renderChain({ eventId: 2, kind: 'something_new' });
    expect(screen.getByText(THANKS_LINE)).toBeInTheDocument();
  });
});
