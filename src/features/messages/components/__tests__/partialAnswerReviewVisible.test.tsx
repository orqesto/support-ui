/**
 * Partial answers (2026-11-16): when the AI auto-reply could answer only some of a customer's
 * questions, the thread is flagged `partial_answer` (nothing sent) or `follow_up_needed` (sent,
 * a colleague must follow up). Like a flood hold, each names itself in the thread header (the card
 * shows the backend's one "Needs review" chip, thread signals 2026-12-22), so the agent sees the follow-up without opening a tooltip. Invented data.
 */
import { describe, expect, it, vi } from 'vitest';
import { message, renderHeader } from './md4.header.utils';
import { screen } from '@testing-library/react';
import type { Message } from '@/types';
import { needsReviewReasonLabel } from '../aiFlagCopy';

vi.mock('@/lib/api-client', () => ({
  apiClient: new Proxy(
    {},
    { get: () => () => Promise.resolve({ data: { success: true, data: [] } }) }
  ),
}));

describe('the reason words', () => {
  it.each([
    ['follow_up_needed', 'Follow-up needed'],
    ['partial_answer', 'Partly answered'],
  ])('%s: its own words (the thread header shows them)', (reason, label) => {
    expect(needsReviewReasonLabel(reason)).toBe(label);
  });
});

describe('thread header', () => {
  it('follow_up_needed: a warning badge names it', async () => {
    renderHeader({
      message: {
        ...message,
        needsHumanReview: true,
        needsReviewReason: 'follow_up_needed',
      } as Message,
    });
    const badge = await screen.findByTestId('header-follow-up-needed-review');
    expect(badge.textContent).toContain('Follow-up needed');
  });

  it('CONTROL — the flood badge keeps its test id', async () => {
    renderHeader({
      message: { ...message, needsHumanReview: true, needsReviewReason: 'flood' } as Message,
    });
    expect(await screen.findByTestId('header-flood-review')).toBeTruthy();
  });
});
