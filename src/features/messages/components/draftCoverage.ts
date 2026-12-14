/**
 * Whether the draft answers what the customer asked, as the backend's answer check judged it
 * (`coverage`). It replaces the confidence percent, which was the similarity of the sources found
 * and read about 95 % on almost every draft. Absent (held, lead and keyword drafts, an older
 * backend) stays absent: no label, no percent.
 *
 * "Answers the question", not "covered by the documentation": the check only runs when the model
 * already named a gap, so a covered draft can still list topics (notCoveredLead below).
 */
export type DraftCoverage = 'covered' | 'partly';

const COVERAGE_LABEL: Record<DraftCoverage, string> = {
  covered: 'Answers the question',
  partly: 'Partly answers the question',
};

/** The one value this bundle knows; anything else (wrong type, new value) reads as absent. */
export const coverageOf = (value: unknown): DraftCoverage | undefined =>
  value === 'covered' || value === 'partly' ? value : undefined;

export const coverageLabel = (value: unknown): string | undefined => {
  const coverage = coverageOf(value);
  return coverage ? COVERAGE_LABEL[coverage] : undefined;
};

/**
 * The lead of the line that lists the topics the knowledge base does not answer (`notCovered`).
 * When the answer check judged that the draft answers the question ('covered'), "Not covered by
 * the knowledge base" read as "the draft does not answer": a customer asked "why can't I order to
 * Portugal anymore?", the knowledge base says we ship there and the draft said so. The check's
 * "yes" also counts a draft that only asks for details, so the topic may still be the main
 * question: the lead says only that the knowledge base lacks it, never that it is minor.
 */
export const notCoveredLead = (coverage: unknown): string =>
  coverageOf(coverage) === 'covered'
    ? 'Also not in the knowledge base'
    : 'Not covered by the knowledge base';
