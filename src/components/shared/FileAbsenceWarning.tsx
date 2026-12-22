/** A draft that only says something is missing from the attached file (BE `fileAbsenceWarning`). */
export const FILE_ABSENCE_WARNING =
  'This draft says something is missing from the attached file; check the file before sending.';

/**
 * The warning on a draft that only says something is missing from the customer's attached file
 * (or asks for the file again), so the backend's content check kept it whole (BE
 * `fileAbsenceWarning`). Shown wherever that draft is; nothing when the field is absent.
 */
export const FileAbsenceWarning = ({
  warn,
  className = 'text-[11px] leading-snug',
}: {
  warn?: unknown;
  className?: string;
}) =>
  warn === true ? (
    <p className={`${className} text-warning`} data-testid="file-absence-warning">
      {FILE_ABSENCE_WARNING}
    </p>
  ) : null;
