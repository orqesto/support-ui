/**
 * Whether the draft answers what the customer asked, as the backend's answer check judged it
 * (`coverage`). It replaces the confidence percent, which was the similarity of the sources found
 * and read about 95 % on almost every draft. Absent (held, lead and keyword drafts, an older
 * backend) stays absent: no label, no percent.
 *
 * "Answers the question", not "covered by the documentation": the check only runs when the model
 * already named a gap, so a covered draft can still list "Not covered: …".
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
