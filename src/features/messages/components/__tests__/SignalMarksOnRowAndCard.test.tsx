import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { MessageThread } from '@/services/message.service';

/**
 * The KB mark and the keyword mark must reach the list row and the board card, not only the
 * SignalMarks component on its own.
 */

vi.mock('@/features/settings/hooks/useAiDraftsOff', () => ({
  useAiDraftsOff: () => ({ off: false, resolved: true }),
  useRefreshAiDrafts: () => () => undefined,
}));
vi.mock('@/hooks/useDepartments', () => ({ useDepartments: () => ({ data: [] }) }));
vi.mock('@/stores/authStore', () => ({ useAuthStore: () => null }));
vi.mock('@/hooks/useCurrentOrgCode', () => ({ useCurrentOrgCode: () => 'ORG' }));
vi.mock('@/services/message.service', () => ({ messageService: {} }));

import { MessageListItem } from '../MessageListItem';
import { KanbanCard } from '../KanbanCard';
import { CHIP_LABELS, KB_FILTER_LABEL, KB_OUTCOME_LABELS } from '../signalLabels';

afterEach(cleanup);

const thread = (): MessageThread =>
  ({
    threadId: 'conv_9',
    publicId: 'ORG-SUP-9',
    sender: 'a@b.example',
    subject: 'Opening hours?',
    status: 'open',
    priority: 'medium',
    lastMessageAt: new Date().toISOString(),
    latestMessage: {
      id: 1,
      conversationId: 9,
      type: 'inbound',
      content: 'When do you open?',
      channel: 'email',
      createdAt: new Date().toISOString(),
      kbOutcome: 'saved_cleaned',
      keywordReply: { ruleId: 1, ruleName: 'Example rule' },
    },
  }) as unknown as MessageThread;

const expectBothMarks = () => {
  expect(screen.getByText(CHIP_LABELS.keyword_reply)).toBeTruthy();
  expect(
    screen.getByText(`${KB_FILTER_LABEL}: ${KB_OUTCOME_LABELS.saved_cleaned}`)
  ).toBeTruthy();
};

describe('signal marks on the list row and the board card', () => {
  it('the list row shows the keyword mark and the KB mark', () => {
    render(
      <MemoryRouter>
        <MessageListItem thread={thread()} onOpen={() => {}} />
      </MemoryRouter>
    );
    expectBothMarks();
  });

  it('the board card shows the keyword mark and the KB mark', () => {
    render(<KanbanCard thread={thread()} onOpen={() => {}} />);
    expectBothMarks();
  });
});
