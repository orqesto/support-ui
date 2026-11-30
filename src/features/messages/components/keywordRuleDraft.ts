/**
 * A keyword rule's reply kept as the stored draft (check-only mode, or held by a check). The
 * backend stores it in two shapes (keyword auto-reply, the withheld draft):
 *  - a PLAIN rule — the team's own text: `source: 'keyword_rule'`, no confidence;
 *  - a "Template + KB" rule — the rule's frame around a knowledge answer: the ANSWER's source
 *    (`documentation`, or `knowledge_base_doc` with `referencedKBId`) and its confidence.
 * Both name the rule (`keywordRule: { id, name }`), and nothing else stores that field: it is what
 * makes a draft a rule's reply. Read by the label alone, the second shape was called the AI's.
 */
type DraftMarks = { source?: unknown; keywordRule?: unknown };

export const isKeywordRuleDraft = (sa: DraftMarks | undefined | null): boolean =>
  sa?.source === 'keyword_rule' || (typeof sa?.keywordRule === 'object' && sa.keywordRule !== null);

/**
 * A PLAIN rule's reply: the team's own text, word for word. Only this one is offered with AI
 * drafts switched off — a rule's knowledge answer is model-written, and that setting promises
 * nothing a model writes ("rules that add a knowledge-base answer do not" send).
 */
export const isPlainRuleDraft = (sa: DraftMarks | undefined | null): boolean =>
  sa?.source === 'keyword_rule';

/**
 * Was the stored answer written FROM the knowledge-base entry it names (`referencedKBId`)? Not a
 * documentation answer: there the entry only filled a gap and stays a source of its own.
 */
export const writtenFromKbEntry = (sa: { source?: unknown } | undefined | null): boolean =>
  sa?.source === 'knowledge_base_doc' || sa?.source === 'knowledge_base_qa';

/** The knowledge a rule's reply was written from: its chip word, or undefined for a plain rule. */
export type RuleKnowledge = 'KB' | 'DOCS';

const RULE_KNOWLEDGE: Record<string, RuleKnowledge> = {
  documentation: 'DOCS',
  knowledge_base: 'KB',
  knowledge_base_doc: 'KB',
  knowledge_base_qa: 'KB',
};

export const ruleKnowledgeOf = (sa: DraftMarks | undefined | null): RuleKnowledge | undefined =>
  isKeywordRuleDraft(sa) &&
  typeof sa?.source === 'string' &&
  Object.prototype.hasOwnProperty.call(RULE_KNOWLEDGE, sa.source)
    ? RULE_KNOWLEDGE[sa.source]
    : undefined;
