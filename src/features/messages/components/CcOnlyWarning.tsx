import { CC_ONLY_WARNING, isCcCheck } from './messageDetailConstants';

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
