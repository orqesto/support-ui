import { AlertTriangle, TrendingUp } from 'lucide-react';
import { coverageLabel, type DraftCoverage } from './draftCoverage';

type DraftConfidenceProps = {
  /** The backend's answer check: does the draft answer the question. Absent = say nothing. */
  coverage?: DraftCoverage;
  /** 'none': the draft was written from documentation of which no section answers the question. */
  knowledgeAnswer?: 'none';
};

/**
 * The corner of the AI draft card. It used to show the similarity of the sources found, so a
 * draft that only says "we will check" read "95% Very Confident". Now it says whether the draft
 * answers the question, or that no documentation section does; with no answer check, nothing.
 */
export const DraftConfidence = ({ coverage, knowledgeAnswer }: DraftConfidenceProps) => {
  if (knowledgeAnswer === 'none') {
    return (
      <div
        className="flex flex-col gap-1 items-end max-w-[15rem] text-right"
        data-testid="draft-no-answer"
      >
        <div className="flex gap-1 items-center text-sm font-semibold text-warning">
          <AlertTriangle className="w-4 h-4" />
          No answer found
        </div>
        <span className="text-xs text-muted-foreground">
          The documentation found does not answer this question. Check the draft before using it.
        </span>
      </div>
    );
  }
  const label = coverageLabel(coverage);
  if (!label) return null;
  return (
    <div
      className="flex gap-1 items-center text-sm font-semibold text-primary"
      data-testid="draft-coverage"
    >
      <TrendingUp className="w-4 h-4" />
      {label}
    </div>
  );
};
