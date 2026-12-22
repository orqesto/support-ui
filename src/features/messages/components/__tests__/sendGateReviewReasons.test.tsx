/**
 * The send gate's hold reasons (2026-11-20): an automatic reply that was not sent flags the thread
 * with ONE named reason. Each has its own words on the list chip, the full badge, the tooltip and
 * the thread header; a reason this bundle has never heard of keeps the plain "Needs review" —
 * never the raw code, never a blank. Invented data.
 */
import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { message, renderHeader } from './md4.header.utils';
import type { Message } from '@/types';
import type { components } from '@/types/generated/api';
import {
  NAMED_REVIEW_REASONS,
  NEEDS_REVIEW_REASON_DETAILS,
  NEEDS_REVIEW_REASON_LABELS,
  NEEDS_REVIEW_UNKNOWN_REASON,
  needsReviewReasonLabel,
  reviewReasonChip,
} from '../aiFlagCopy';

vi.mock('@/lib/api-client', () => ({
  apiClient: new Proxy(
    {},
    { get: () => () => Promise.resolve({ data: { success: true, data: [] } }) }
  ),
}));

/** The backend's NEEDS_REVIEW_REASONS entries the send gate added, with this app's words. */
const GATE_REASONS: [string, string][] = [
  ['restricted_topic', 'Restricted topic or amount'],
  ['hold_phrase', 'Held phrase'],
  ['no_customer_request', 'Not a customer request'],
  ['needs_lookup_or_action', 'Needs lookup or action'],
  ['own_service_question', 'About your own product'],
  ['promises_follow_up', 'Reply promised a follow-up'],
  ['does_not_answer', 'Reply missed the question'],
  ['unsupported_by_sources', 'Reply beyond the KB'],
  ['not_from_knowledge', 'Reply not from the KB'],
  ['spam_verdict', 'Spam check not cleared'],
];

const row = (over: Record<string, unknown> = {}) =>
  ({
    id: 7,
    channel: 'email',
    sender: 'buyer@shop.example',
    status: 'open',
    needsHumanReview: true,
    createdAt: '2026-11-20T09:00:00Z',
    metadata: {},
    ...over,
  }) as unknown as Message;

describe('send gate hold reasons → words', () => {
  it.each(GATE_REASONS)('%s: label and a one-line explanation', (code, label) => {
    expect(needsReviewReasonLabel(code)).toBe(label);
    const detail = NEEDS_REVIEW_REASON_DETAILS[code];
    expect(detail).toMatch(/sent/);
    expect(reviewReasonChip(code)).toEqual({ label, tooltip: detail });
    expect(NAMED_REVIEW_REASONS).toContain(code);
  });

  it('send_failed names itself, with its existing label', () => {
    expect(NAMED_REVIEW_REASONS).toContain('send_failed');
    expect(needsReviewReasonLabel('send_failed')).toBe('Send failed');
    expect(reviewReasonChip('send_failed')).toEqual({
      label: 'Send failed',
      tooltip: NEEDS_REVIEW_REASON_DETAILS['send_failed'] ?? 'Send failed',
    });
  });

  it.each(GATE_REASONS)('%s: the thread header carries the label', async (code, label) => {
    renderHeader({ message: { ...message, ...row({ needsReviewReason: code }) } as Message });
    const badge = await screen.findByTestId(`header-${code.replaceAll('_', '-')}-review`);
    expect(badge.textContent).toContain(label);
  });

  it('the thread header names a restricted topic, with the explanation behind it', async () => {
    renderHeader({
      message: {
        ...message,
        needsHumanReview: true,
        needsReviewReason: 'restricted_topic',
      } as Message,
    });
    const badge = await screen.findByTestId('header-restricted-topic-review');
    expect(badge.textContent).toContain('Restricted topic or amount');
  });
});

describe('a reply held because it only declined (blocked_gate)', () => {
  it('names itself in the thread header', async () => {
    renderHeader({
      message: { ...message, needsHumanReview: true, needsReviewReason: 'blocked_gate' } as Message,
    });
    const badge = await screen.findByTestId('header-blocked-gate-review');
    expect(badge.textContent).toContain('Held by a send rule');
  });

  it('CONTROL — a reason that is not named has no words of its own and no header pill', async () => {
    expect(NAMED_REVIEW_REASONS).not.toContain('low_confidence');
    renderHeader({
      message: {
        ...message,
        needsHumanReview: true,
        needsReviewReason: 'low_confidence',
      } as Message,
    });
    await screen.findAllByText(/./);
    expect(screen.queryByTestId('header-low-confidence-review')).toBeNull();
  });
});

describe("every review reason of the backend's contract has words", () => {
  type Code = Exclude<
    NonNullable<components['schemas']['MessageListItem']['needsReviewReason']>,
    'other'
  >;
  // Keyed by the generated type: a code added to the contract fails the type-check here until
  // it is listed, and the test below until it has a label.
  const CONTRACT_CODES: Record<Code, true> = {
    low_confidence: true,
    blocked_gate: true,
    plan_limit: true,
    escalation: true,
    ai_reply_limit: true,
    needs_info: true,
    ai_error: true,
    send_failed: true,
    reopened: true,
    suspicious_in_thread: true,
    lead_escalated: true,
    flood: true,
    partial_answer: true,
    follow_up_needed: true,
    reply_unchecked: true,
    restricted_topic: true,
    hold_phrase: true,
    no_customer_request: true,
    needs_lookup_or_action: true,
    own_service_question: true,
    promises_follow_up: true,
    does_not_answer: true,
    unsupported_by_sources: true,
    not_from_knowledge: true,
    spam_verdict: true,
    source_other_team: true,
    rule_order_unresolved: true,
  };

  it.each(Object.keys(CONTRACT_CODES))('%s', (code) => {
    expect(needsReviewReasonLabel(code)).toEqual(expect.stringMatching(/\S/));
  });

  /** Codes the backend is adding and the generated contract does not list yet; drop on regen. */
  const PENDING_CODES: string[] = [];

  it('…and this app labels no code the contract does not have', () => {
    expect(Object.keys(NEEDS_REVIEW_REASON_LABELS).sort()).toEqual(
      [...Object.keys(CONTRACT_CODES), ...PENDING_CODES].sort()
    );
  });
});

describe("a keyword rule's reply that lacks the order details (rule_order_unresolved)", () => {
  const code = 'rule_order_unresolved';
  const detail =
    "A keyword rule's reply needs the customer's order details that could not be found automatically — see the note on the thread";

  it('names itself in the thread header, the tooltip points to the note', async () => {
    expect(reviewReasonChip(code)).toEqual({ label: 'Order details missing', tooltip: detail });
    renderHeader({ message: { ...message, ...row({ needsReviewReason: code }) } as Message });
    const badge = await screen.findByTestId('header-rule-order-unresolved-review');
    expect(badge.textContent).toContain('Order details missing');
  });
});

describe('a reason this bundle does not know (a newer backend)', () => {
  it.each([['ask_unchecked'], ['some_future_hold'], ['constructor']])(
    '%s: "Needs review" pointing to the Activity, never the code',
    (code) => {
      expect(needsReviewReasonLabel(code)).toBeNull();
      expect(reviewReasonChip(code)).toEqual({
        label: 'Needs review',
        tooltip: NEEDS_REVIEW_UNKNOWN_REASON,
      });
    }
  );

  it.each([['some_future_hold'], ['constructor']])(
    'a backend that serves the signals: the header says "Needs review" for %s, never the code',
    async (code) => {
      renderHeader({
        message: { ...message, ...row({ needsReviewReason: code, nextStep: 'review' }) } as Message,
      });
      const badge = await screen.findByTestId(`header-${code.replaceAll('_', '-')}-review`);
      expect(badge.textContent).toBe('Needs review');
    }
  );

  it.each([[null], [undefined], ['other']])(
    'CONTROL — no reason (%s): the plain "Needs review" tooltip',
    (code) => {
      expect(reviewReasonChip(code)).toEqual({ label: 'Needs review', tooltip: 'Needs review' });
    }
  );

  it('CONTROL — a known reason keeps its own tooltip, not the fallback', () => {
    expect(reviewReasonChip('spam_verdict').tooltip).toBe(
      NEEDS_REVIEW_REASON_DETAILS['spam_verdict']
    );
  });

  it('CONTROL — a known reason does put its words on the header chip', async () => {
    renderHeader({
      message: {
        ...message,
        ...row({ needsReviewReason: 'spam_verdict', nextStep: 'review' }),
      } as Message,
    });
    const badge = await screen.findByTestId('header-spam-verdict-review');
    expect(badge.textContent).toBe('Spam check not cleared');
  });

  it('the thread header shows no reason chip for it', async () => {
    renderHeader({
      message: {
        ...message,
        needsHumanReview: true,
        needsReviewReason: 'some_future_hold',
      } as Message,
    });
    await screen.findAllByText(/./);
    expect(screen.queryByTestId('header-some-future-hold-review')).toBeNull();
    expect(screen.queryByText('some_future_hold')).toBeNull();
  });
});
