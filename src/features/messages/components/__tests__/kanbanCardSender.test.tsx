/**
 * The board card names the sender as the list's rows and cards do (Messages list v4): the name,
 * else the bare address — never the whole `Name <addr>` line (staging, 2026-10-23).
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import type { MessageThread } from '@/services/message.service';
import { KanbanCard } from '../KanbanCard';

vi.mock('@/features/settings/hooks/useAiDraftsOff', () => ({
  useAiDraftsOff: () => ({ off: false, resolved: true }),
  useRefreshAiDrafts: () => () => undefined,
}));
vi.mock('@/hooks/useDepartments', () => ({ useDepartments: () => ({ data: [] }) }));
vi.mock('@/stores/authStore', () => ({ useAuthStore: () => null }));
vi.mock('@/hooks/useCurrentOrgCode', () => ({ useCurrentOrgCode: () => 'COR' }));

afterEach(cleanup);

const thread = (sender: string, over: Record<string, unknown> = {}): MessageThread =>
  ({
    threadId: 'conv_7',
    publicId: 'COR-SUP-7',
    sender,
    subject: 'Refund?',
    status: 'open',
    priority: 'medium',
    lastMessageAt: new Date().toISOString(),
    latestMessage: {
      id: 1,
      conversationId: 7,
      type: 'inbound',
      content: 'Where is my refund?',
      channel: 'email',
      createdAt: new Date().toISOString(),
      metadata: {},
      ...over,
    },
  }) as unknown as MessageThread;

describe('KanbanCard — sender', () => {
  it('shows the name without the address', () => {
    render(<KanbanCard thread={thread('Ada Lovelace <ada@shop.example>')} onOpen={() => {}} />);
    expect(screen.getByText('Ada Lovelace')).toBeTruthy();
    expect(screen.queryByText(/<ada@shop\.example>/)).toBeNull();
  });

  it('shows an address once when the name is the address', () => {
    render(<KanbanCard thread={thread('ada@shop.example <ada@shop.example>')} onOpen={() => {}} />);
    expect(screen.getByText('ada@shop.example')).toBeTruthy();
  });
});

describe('KanbanCard — the status words the list uses', () => {
  it('a closed card in the Resolved lane says Closed (D-11)', () => {
    render(
      <KanbanCard
        thread={thread('ada@shop.example', { status: 'closed' })}
        onOpen={() => {}}
        colId="resolved"
      />
    );
    expect(screen.getByText('Closed')).toBeTruthy();
  });

  it('a binned card says Not customer work (D-11)', () => {
    render(
      <KanbanCard
        thread={thread('ada@shop.example', {
          status: 'closed',
          metadata: { notCustomerWork: { by: 1, at: '2026-12-01T10:00:00Z', reason: null } },
        })}
        onOpen={() => {}}
        colId="resolved"
      />
    );
    expect(screen.getByText('Not customer work')).toBeTruthy();
  });

  it('a resolved card carries no extra status chip — the lane says it (control)', () => {
    render(
      <KanbanCard
        thread={thread('ada@shop.example', { status: 'resolved' })}
        onOpen={() => {}}
        colId="resolved"
      />
    );
    expect(screen.queryByText('Closed')).toBeNull();
    expect(screen.queryByText('Resolved')).toBeNull();
  });
});

describe('KanbanCard — one unread rule with the list (D-17)', () => {
  const unread = (over: Record<string, unknown>) =>
    ({ ...thread('ada@shop.example', over), isRead: false }) as MessageThread;

  it('an unread suspicious thread in a work lane shows the dot, as its list row does', () => {
    render(
      <KanbanCard
        thread={unread({ status: 'open', isSuspicious: true })}
        onOpen={() => {}}
        colId="open"
      />
    );
    expect(screen.getByLabelText('Unread')).toBeTruthy();
  });

  it('an unread ordinary thread in a work lane shows no dot (control)', () => {
    render(<KanbanCard thread={unread({ status: 'open' })} onOpen={() => {}} colId="open" />);
    expect(screen.queryByLabelText('Unread')).toBeNull();
  });

  it('an unread not-analysed thread in its triage lane shows the dot (control)', () => {
    render(
      <KanbanCard thread={unread({ status: 'filtered' })} onOpen={() => {}} colId="not_analysed" />
    );
    expect(screen.getByLabelText('Unread')).toBeTruthy();
  });
});
