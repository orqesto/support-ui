import { describe, expect, it } from 'vitest';
import { featureLabel } from '../ReasoningCard';

/**
 * Every feature id the backend serves in `options.features` (support-service
 * aiFeatureAudience.ts, 2026-11-19) has a readable name: the console showed
 * `translation_repair` and `telegram_thanks_check` raw.
 */
const SERVED_FEATURES = [
  'suggested_answer',
  'lead_qualification',
  'clarifying_questions',
  'follow_up',
  'missing_info',
  'response_rules',
  'chat_widget',
  'landing_assistant',
  'translation',
  'question_split',
  'translation_repair',
  'telegram_thanks_check',
  'answer_check',
  'ticket_enhance',
  'spam_detection',
  'billing_extraction',
  'ocr_refine',
  'kb_quality',
  'kb_consolidation',
  'kb_vision',
  'reply_style',
  'vision',
  'language_detection',
  'message_analysis',
  'message_enrichment',
  'routing_value_suggest',
  'routing_test',
  'contradiction_detection',
  'rule_seed_enrichment',
  'other',
  // 2026-12-03: served by aiFeatureAudience.ts, shown raw until then.
  'translation_retrieval',
  'doc_rerank',
  'refusal_check',
  'send_gate_check',
  'ask_email_check',
  'team_choice',
  // The AI team + category pick: served by aiFeatureAudience.ts with it.
  'category_pick',
  'team_category_pick',
];

describe('ReasoningCard feature names', () => {
  it.each(SERVED_FEATURES)('%s has a readable name, not its raw id', (feature) => {
    expect(featureLabel(feature)).not.toBe(feature);
  });

  it('the two ids reported raw read as words', () => {
    expect(featureLabel('translation_repair')).toBe('Translation repair (re-ask of a bad copy)');
    expect(featureLabel('telegram_thanks_check')).toBe('Telegram thank-you check');
  });
});
