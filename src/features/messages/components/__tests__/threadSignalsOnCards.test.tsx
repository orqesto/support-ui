/**
 * The list row, the compact row and the board card render the SERVED thread signals (design
 * 2026-12-22 §3): the backend's next step as the one chip, and its facts beside it. They compute
 * no chip of their own, so the three surfaces cannot disagree (D-22, D-23), and Spam/Suspicious
 * is one pill from the served `warning` (D-16).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { MessageThread } from '@/services/message.service';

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

afterEach(cleanup);

const served = {
  nextStep: null,
  warning: null,
  autoHandledAt: null,
  autoReplyMadeBy: null,
  draftMadeBy: null,
  draftWithdrawn: null,
  contradiction: false,
  lead: false,
};

const threadWith = (over: Record<string, unknown>): MessageThread => {
  const latest = {
    id: 1,
    conversationId: 9,
    type: 'inbound',
    status: 'open',
    content: 'When do you open?',
    channel: 'email',
    createdAt: new Date().toISOString(),
    lastReplyFromClient: true,
    isSuspicious: false,
    metadata: { spamCheck: { isSpam: false, category: 'legitimate' } },
    ...served,
    ...over,
  };
  return {
    threadId: 'conv_9',
    publicId: 'ABC-SUP-9',
    sender: 'a@b.example',
    subject: 'Opening hours?',
    status: 'open',
    priority: 'medium',
    messageCount: 1,
    lastReplyFromClient: true,
    lastMessageAt: new Date().toISOString(),
    latestMessage: latest,
    latestIncomingMessage: latest,
  } as unknown as MessageThread;
};

const renderRow = (thread: MessageThread, density: 'comfortable' | 'compact' = 'comfortable') =>
  render(
    <MemoryRouter>
      <MessageListItem thread={thread} onOpen={() => {}} density={density} />
    </MemoryRouter>
  );
const renderCard = (thread: MessageThread) =>
  render(<KanbanCard thread={thread} onOpen={() => {}} />);

const OLD_CHIP_WORDS = [
  'Needs review · draft ready',
  'Rule reply ready',
  'Rule suggestion',
  'Suggested reply',
  'No reply needed',
  'Needs info',
  'Keyword auto-reply',
];

describe('the next-step chip on every surface', () => {
  it.each([
    ['review', 'Needs review'],
    ['suggestion', 'Suggestion'],
    ['customer_waits', 'Customer waits'],
  ] as const)('%s: the row and the board card show "%s"', (value, label) => {
    renderRow(threadWith({ nextStep: value }));
    expect(screen.getAllByText(label)).toHaveLength(1);
    cleanup();
    renderCard(threadWith({ nextStep: value }));
    expect(screen.getAllByText(label)).toHaveLength(1);
  });

  it('an older backend (no nextStep): no chip, never the old card rule', () => {
    const old = threadWith({
      nextStep: undefined,
      needsHumanReview: true,
      metadata: {
        suggestedAnswer: {
          answer: 'Hello',
          source: 'keyword_rule',
          keywordRule: { name: 'Hours' },
        },
        noReplyMarker: { kind: 'thanks' },
        analysis: { needsMoreInfo: true },
      },
      keywordReply: { ruleId: 1, ruleName: 'Hours' },
      botHandled: true,
    });
    for (const view of [() => renderRow(old), () => renderCard(old)]) {
      view();
      for (const words of [...OLD_CHIP_WORDS, 'Needs review', 'Auto-handled']) {
        expect(screen.queryByText(words)).toBeNull();
      }
      cleanup();
    }
  });

  it('the envelope chips are off the card (the reason is in the thread)', () => {
    const copied = threadWith({
      metadata: { envelope: { position: 'cc', senderIsColleague: false } },
    });
    renderRow(copied);
    expect(screen.queryByText("You're on Cc")).toBeNull();
  });
});

describe('the facts beside the chip', () => {
  const facts = threadWith({
    nextStep: 'customer_waits',
    autoHandledAt: '2026-12-01T10:00:00Z',
    autoReplyMadeBy: 'ai',
    contradiction: true,
    lead: true,
  });

  it('D-22: the board card shows the same chip and facts as the list row', () => {
    const shown = ['Customer waits', 'Contradiction', 'Auto-handled', 'Lead'];
    renderRow(facts);
    for (const words of shown) expect(screen.getByText(words)).toBeTruthy();
    cleanup();
    renderCard(facts);
    for (const words of shown) expect(screen.getByText(words)).toBeTruthy();
  });

  it('served facts are the only source: false/null show nothing, whatever the metadata says', () => {
    const quiet = threadWith({
      nextStep: 'customer_waits',
      metadata: {
        spamCheck: { isSpam: false, category: 'legitimate' },
        contradictionCheck: { result: { hasContradiction: true } },
      },
      isLead: true,
      botHandled: true,
    });
    renderRow(quiet);
    for (const words of ['Contradiction', 'Auto-handled', 'Lead']) {
      expect(screen.queryByText(words)).toBeNull();
    }
  });

  it('D-16: a suspicious thread shows ONE Suspicious pill, on the row and on the board card', () => {
    const suspicious = threadWith({
      nextStep: 'review',
      warning: 'suspicious',
      isSuspicious: true,
      metadata: { spamCheck: { isSpam: false, category: 'suspicious' } },
    });
    renderRow(suspicious);
    expect(screen.getAllByText('Suspicious')).toHaveLength(1);
    cleanup();
    renderCard(suspicious);
    expect(screen.getAllByText('Suspicious')).toHaveLength(1);
  });

  it('the served warning decides: null shows no Suspicious though the row flag says so', () => {
    renderRow(threadWith({ warning: null, isSuspicious: true }));
    expect(screen.queryByText('Suspicious')).toBeNull();
  });

  it('served spam: the Spam pill', () => {
    renderRow(threadWith({ warning: 'spam', isSpam: false }));
    expect(screen.getByText('Spam')).toBeTruthy();
  });
});

describe('D-23: the compact row keeps the chip visible', () => {
  it('with three or more signals, the chip is among the two the line shows', () => {
    const busy = threadWith({
      nextStep: 'suggestion',
      warning: 'suspicious',
      isSuspicious: true,
      contradiction: true,
      autoHandledAt: '2026-12-01T10:00:00Z',
      autoReplyMadeBy: 'keyword_rule',
      lead: true,
      slaResponseMinutes: 60,
      slaWaitStartedAt: new Date(Date.now() - 3 * 3600_000).toISOString(),
    });
    renderRow(busy, 'compact');
    const lines = Array.from(document.querySelectorAll('[class*="nth-child(n+3)"]'));
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      const children = Array.from(line.children);
      expect(children.length).toBeGreaterThanOrEqual(3);
      const at = children.findIndex((child) => child.textContent === 'Suggestion');
      expect(at).toBeGreaterThanOrEqual(0);
      expect(at).toBeLessThan(2);
    }
  });
});
