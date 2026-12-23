import { CC_ONLY_WARNING, isCcCheck } from './messageDetailConstants';
import { FileAbsenceWarning } from '@/components/shared/FileAbsenceWarning';

/** The warning under a draft written for mail our team is only copied on (BE `ccCheck`). */
export const CcOnlyWarning = ({
  check,
  className = 'text-[11px] leading-snug',
}: {
  check?: unknown;
  className?: string;
}) =>
  isCcCheck(check) ? (
    <p className={`${className} text-warning`} data-testid="cc-only-warning">
      {CC_ONLY_WARNING}
    </p>
  ) : null;

/** A stored draft's warnings (the AI tab's suggestion): Cc-only, then the attached-file one. */
export const StoredDraftWarnings = ({
  draft,
}: {
  draft?: { ccCheck?: unknown; fileAbsenceWarning?: unknown };
}) => (
  <>
    <CcOnlyWarning check={draft?.ccCheck} />
    <FileAbsenceWarning warn={draft?.fileAbsenceWarning} />
  </>
);
