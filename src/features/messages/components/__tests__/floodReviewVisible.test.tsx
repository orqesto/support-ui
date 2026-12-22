/**
 * A flood hold names itself where agents look (owner 2026-11-13, chip text "Too many messages at
 * once"): the thread header (the full-size signal badge already carries it as a suffix). The card
 * shows the backend's one "Needs review" chip (thread signals 2026-12-22). Any other
 * reason, and an older backend that never sends `flood`, read exactly as before.
 */
import { describe, expect, it, vi } from 'vitest';
import { message, renderHeader } from './md4.header.utils';
import { screen } from '@testing-library/react';
import type { Message } from '@/types';

// In each test file, not the shared utils: the apiClient path scanner
// (servicePathsCarryApiPrefix.test.ts) reads every module that is not itself a test.
vi.mock('@/lib/api-client', () => ({
  apiClient: new Proxy(
    {},
    { get: () => () => Promise.resolve({ data: { success: true, data: [] } }) }
  ),
}));

const FLOOD = 'Too many messages at once';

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
