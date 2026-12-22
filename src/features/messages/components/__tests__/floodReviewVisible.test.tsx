/**
 * A flood hold names itself where agents look (owner 2026-11-13, chip text "Too many messages at
 * once"): the thread header (the full-size signal badge already carries it as a suffix). The card
 * shows the backend's one "Needs review" chip (thread signals 2026-12-22). Any other
 * reason, and an older backend that never sends `flood`, read exactly as before.
 */
import { describe, expect, it, vi } from 'vitest';
import { message, renderHeader } from './md4.header.utils';
import { render, screen } from '@testing-library/react';
import type { Message } from '@/types';
import { MessageSignalBadges } from '../MessageSignalBadges';

// In each test file, not the shared utils: the apiClient path scanner
// (servicePathsCarryApiPrefix.test.ts) reads every module that is not itself a test.
vi.mock('@/lib/api-client', () => ({
  apiClient: new Proxy(
    {},
    { get: () => () => Promise.resolve({ data: { success: true, data: [] } }) }
  ),
}));

const FLOOD = 'Too many messages at once';

const row = (over: Record<string, unknown> = {}) =>
  ({
    id: 7,
    channel: 'telegram',
    sender: 'chat-user@shop.example',
    status: 'open',
    needsHumanReview: false,
    createdAt: '2026-11-13T09:00:00Z',
    metadata: {},
    ...over,
  }) as unknown as Message;

describe('full-size signal badge', () => {
  it('CONTROL — the full-size badge is unchanged: "Needs review · reason"', () => {
    render(
      <MessageSignalBadges message={row({ needsHumanReview: true, needsReviewReason: 'flood' })} />
    );
    expect(screen.getByText('Needs review').textContent).toContain(FLOOD);
  });
});

describe('thread header', () => {
  it('flood: a warning badge names it', async () => {
    renderHeader({
      message: { ...message, needsHumanReview: true, needsReviewReason: 'flood' } as Message,
    });
    const badge = await screen.findByTestId('header-flood-review');
    expect(badge.textContent).toContain(FLOOD);
  });

  it.each([
    ['another reason', { needsHumanReview: true, needsReviewReason: 'plan_limit' }],
    ['an older backend (no reason)', { needsHumanReview: true }],
    ['no review at all', { needsHumanReview: false, needsReviewReason: 'flood' }],
  ])('CONTROL — %s: no flood badge', async (_label, over) => {
    renderHeader({ message: { ...message, ...over } as Message });
    await screen.findByText('In progress');
    expect(screen.queryByTestId('header-flood-review')).toBeNull();
    expect(screen.queryByText(FLOOD)).toBeNull();
  });
});
