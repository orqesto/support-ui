import { describe, expect, it } from 'vitest';
import {
  autoRoutedReasonLabel,
  autoRoutedTooltip,
  hasActiveContradiction,
  needsReviewReasonLabel,
  needsReviewTooltip,
} from '../aiFlagCopy';
import { getAiState, getRiskSignals } from '../inboxCardHelpers';
import { analysisInfoValue } from '../AnalysisDegradedHint';
import { buildFilterDefs, EMPTY_DYNAMIC_OPTIONS } from '../filters/filterSchema';
import { normalizeAiStateCsv } from '@/features/messages/hooks/useMessagesUrlSync';
import type { Message } from '@/types';
import type { ContradictionCheckMetadata } from '@/types/ai';
import type { MessageThread } from '@/services/message.service';

/**
 * The AI flags explained (old-AI-features audit, 2026-10-21). Every new field is optional: an
 * older backend sends none of them and each surface must read exactly as before.
 */

describe('needs-review reason → words', () => {
  it.each([
    ['low_confidence', 'Low confidence draft'],
    ['blocked_gate', 'Held by a send rule'],
    ['plan_limit', 'Plan limit reached'],
    ['escalation', 'Escalation phrase'],
    ['ai_reply_limit', 'Customer replied after the AI'],
    ['needs_info', 'Needs more information'],
    ['ai_error', 'AI error'],
    ['send_failed', 'Send failed'],
    ['reopened', 'Reopened'],
    ['suspicious_in_thread', 'Suspicious reply'],
    ['lead_escalated', 'Qualified lead'],
  ])('%s → "%s"', (code, words) => {
    expect(needsReviewReasonLabel(code)).toBe(words);
    expect(needsReviewTooltip(code)).toBe(`Needs review: ${words}`);
  });

  it('partial answers (2026-11-16): their own words, the explanation in the tooltip', () => {
    expect(needsReviewReasonLabel('partial_answer')).toBe("AI couldn't answer every question");
    expect(needsReviewReasonLabel('follow_up_needed')).toBe('Follow-up needed');
    expect(needsReviewTooltip('partial_answer')).toMatch(/nothing was sent/);
    expect(needsReviewTooltip('follow_up_needed')).toMatch(/colleague will follow up/);
  });

  it('a reply the check could not run on (2026-11-20): its own words, nothing sent, in the tooltip', () => {
    expect(needsReviewReasonLabel('reply_unchecked')).toBe('Reply not checked');
    expect(needsReviewTooltip('reply_unchecked')).toBe(
      "Needs review: A check on the automatic reply or on the customer's message could not run (for example, no AI provider is set up), so nothing was sent"
    );
    // Control: a held refusal keeps the send-rule words.
    expect(needsReviewReasonLabel('blocked_gate')).toBe('Held by a send rule');
  });

  it('flood (Telegram flood rule, 2026-11-13): short chip, the long explanation in the tooltip', () => {
    expect(needsReviewReasonLabel('flood')).toBe('Too many messages at once');
    expect(needsReviewTooltip('flood')).toBe(
      'Needs review: Too many messages at once – saved for you, bot did not answer'
    );
    // Control: the per-thread AI limit keeps its own words.
    expect(needsReviewTooltip('ai_reply_limit')).toBe(
      'Needs review: Customer replied after the AI'
    );
  });

  it.each([['other'], [null], [undefined], ['']])(
    '%s → no reason, the plain "Needs review"',
    (code) => {
      expect(needsReviewReasonLabel(code)).toBeNull();
      expect(needsReviewTooltip(code)).toBe('Needs review');
    }
  );

  it.each([['brand_new_code'], ['toString']])(
    '%s → a code without words: "Needs review" pointing to the Activity',
    (code) => {
      expect(needsReviewReasonLabel(code)).toBeNull();
      expect(needsReviewTooltip(code)).toBe("Needs review — see the thread's Activity for why");
    }
  );
});

describe('auto-assign reason → words', () => {
  it.each([
    ['contact_manager', "Assigned automatically: contact's manager"],
    ['client_history', 'Assigned automatically: handled this customer before'],
    ['skill_match', 'Assigned automatically: skills match'],
    ['load_balance', 'Assigned automatically: least busy'],
  ])('%s → "%s"', (code, words) => {
    expect(autoRoutedReasonLabel(code)).toBe(words);
  });

  it.each([[null], [undefined], ['manual'], ['hasOwnProperty']])('%s → nothing', (code) => {
    expect(autoRoutedReasonLabel(code)).toBeNull();
  });
});

const thread = { isLead: false } as unknown as MessageThread;
const msg = (over: Partial<Message> & { metadata?: Record<string, unknown> }) =>
  ({ id: 1, needsHumanReview: false, metadata: {}, ...over }) as unknown as Message;

describe('card AI-state chip carries the reason in its tooltip', () => {
  it('a reason: label stays short, tooltip names it', () => {
    const state = getAiState(
      msg({ needsHumanReview: true, needsReviewReason: 'plan_limit' }),
      thread
    );
    expect(state).toEqual({
      value: 'review',
      label: 'Needs review',
      tooltip: 'Needs review: Plan limit reached',
    });
  });

  it('CONTROL — an older backend (no reason): the plain "Needs review"', () => {
    expect(getAiState(msg({ needsHumanReview: true }), thread)?.tooltip).toBe('Needs review');
  });

  it('a lead reads "Lead", not "Qualified lead" — with its stage when there is one', () => {
    const lead = { isLead: true } as unknown as MessageThread;
    expect(getAiState(msg({}), lead)).toEqual({ value: 'lead', label: 'Lead', tooltip: 'Lead' });
    expect(getAiState(msg({ metadata: { leadState: { stage: 'needs_budget' } } }), lead)).toEqual({
      value: 'lead',
      label: 'Lead · needs budget',
      tooltip: 'Lead · stage: needs budget',
    });
  });
});

const flagged = (dismissedAt?: string): ContradictionCheckMetadata =>
  ({
    triggeredBy: 'auto_pattern',
    claimToVerify: 'x',
    checkedAt: '2026-10-21T10:00:00Z',
    result: { hasContradiction: true, confidence: 'high' },
    ...(dismissedAt ? { dismissedAt } : {}),
  }) as ContradictionCheckMetadata;

describe('a dismissed contradiction is no contradiction', () => {
  it('dismissed → not active, and no card risk signal', () => {
    const check = flagged('2026-10-21T11:00:00Z');
    expect(hasActiveContradiction(check)).toBe(false);
    const keys = getRiskSignals(msg({ metadata: { contradictionCheck: check } })).map(
      (signal) => signal.key
    );
    expect(keys).not.toContain('contradiction');
  });

  it('CONTROL — undismissed (older backend, no dismissedAt) still flags', () => {
    expect(hasActiveContradiction(flagged())).toBe(true);
    const keys = getRiskSignals(msg({ metadata: { contradictionCheck: flagged() } })).map(
      (signal) => signal.key
    );
    expect(keys).toContain('contradiction');
  });
});

describe('the Info facet when the AI could not judge', () => {
  it('degraded → "Not judged", never "Complete"', () => {
    expect(analysisInfoValue({ needsMoreInfo: false, analysisDegraded: true })).toBe('Not judged');
  });

  it('CONTROL — not degraded / absent: as before', () => {
    expect(analysisInfoValue({ needsMoreInfo: false })).toBe('Complete');
    expect(analysisInfoValue({ needsMoreInfo: true, analysisDegraded: false })).toBe('Needs more');
    expect(analysisInfoValue({})).toBeNull();
    expect(analysisInfoValue(undefined)).toBeNull();
  });
});

describe('AI-state filter: "AI suggested" retired, old links still land', () => {
  const aiOptions = (leadsHidden?: boolean) =>
    buildFilterDefs({ ...EMPTY_DYNAMIC_OPTIONS, leadsHidden })
      .find((def) => def.key === 'aiState')
      ?.options?.map((option) => option.value);

  it('is no longer offered, and Bot handled stays', () => {
    expect(aiOptions()).not.toContain('ai_suggested');
    expect(aiOptions()).toContain('bot_handled');
  });

  // An older backend's list (signals absent); the new backend's reading is normalizeAiStateCsv.test.
  it('an old ?aiState=ai_suggested opens Needs review; in_human_work and junk drop', () => {
    expect(normalizeAiStateCsv('ai_suggested', false)).toBe('needs_review');
    expect(normalizeAiStateCsv('in_human_work', false)).toBeUndefined();
    expect(normalizeAiStateCsv('nonsense', false)).toBeUndefined();
    expect(normalizeAiStateCsv(null, false)).toBeUndefined();
  });

  it('CONTROL — current values pass through unchanged', () => {
    for (const value of aiOptions() ?? []) expect(normalizeAiStateCsv(value, false)).toBe(value);
  });

  it('"Lead" is offered unless lead qualification is not configured', () => {
    expect(aiOptions(true)).not.toContain('lead');
    expect(aiOptions(false)).toContain('lead');
    expect(aiOptions(undefined)).toContain('lead');
  });
});

describe('autoRoutedTooltip — the skill evidence (BE spec 2026-11-02 skill routing §6.7)', () => {
  it('names each matched skill and the customer’s words that matched', () => {
    expect(
      autoRoutedTooltip('skill_match', [
        { key: 'payment_sys', value: 'usdt', source: 'keyword', evidence: 'Tether' },
        { key: 'lang', value: 'spanish', source: 'language', evidence: 'es' },
      ])
    ).toBe(
      'Assigned automatically: skills match — payment_sys = usdt (mentions “Tether”); lang = spanish (detected language)'
    );
  });

  it('says when the AI judged it', () => {
    expect(
      autoRoutedTooltip('skill_match', [
        { key: 'payment_sys', value: 'usdc', source: 'ai', evidence: 'TRC20' },
      ])
    ).toBe(
      'Assigned automatically: skills match — payment_sys = usdc (AI judged; mentions “TRC20”)'
    );
  });

  it('an older backend (no matches) or malformed entries → the plain label', () => {
    expect(autoRoutedTooltip('skill_match', undefined)).toBe(
      'Assigned automatically: skills match'
    );
    expect(autoRoutedTooltip('skill_match', [{ nope: 1 } as never])).toBe(
      'Assigned automatically: skills match'
    );
    expect(autoRoutedTooltip('load_balance', [])).toBe('Assigned automatically: least busy');
    expect(autoRoutedTooltip('mystery', [])).toBeNull();
  });
});
