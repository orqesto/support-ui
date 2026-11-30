/**
 * The name of a suggestion source in "Suggested Answer Usage" (the source a reply's insert
 * reported). A source this build does not know is shown as the backend sent it.
 */
const LABELS: Record<string, string> = {
  'ai-generated': 'AI Generated',
  lead_qualification: 'Lead Qualification',
  knowledge_base: 'Knowledge Base',
  // A plain keyword rule's kept reply, inserted by an agent (check-only mode).
  keyword_rule: 'Keyword rule',
};

const known = (source: string): boolean => Object.prototype.hasOwnProperty.call(LABELS, source);

export const suggestionSourceLabel = (source: string): string =>
  known(source) ? LABELS[source] : source;

/**
 * The row's text classes. Only a raw source code is capitalised by CSS: a name written here is
 * shown as written ("Keyword rule", not "Keyword Rule").
 */
export const suggestionSourceClass = (source: string): string =>
  known(source) ? 'text-sm' : 'text-sm capitalize';
