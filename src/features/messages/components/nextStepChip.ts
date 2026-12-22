import type { Message, NextStep } from '@/types';
import { CHIP_LABELS } from './signalLabels';

export type NextStepChip = {
  value: NextStep;
  label: 'Needs review' | 'Suggestion' | 'Customer waits';
  tooltip: string;
};

const CHIPS: Record<NextStep, NextStepChip> = {
  review: {
    value: 'review',
    label: CHIP_LABELS.review,
    tooltip: 'A person must look at this thread. The reason is in the thread.',
  },
  suggestion: {
    value: 'suggestion',
    label: CHIP_LABELS.suggestion,
    tooltip: 'A reply is prepared. Open the thread to review and send it.',
  },
  customer_waits: {
    value: 'customer_waits',
    label: CHIP_LABELS.customer_waits,
    tooltip: 'The customer wrote last and no reply is prepared.',
  },
};

/**
 * The thread's one next-step chip: the backend's `nextStep`, looked up (thread signals design
 * 2026-12-22 §3.1). It reads no other field: the backend computed it once, and every surface
 * (row, compact row, board card) shows the same chip the Signals filter lists. `null` = no chip:
 * nothing for us to do now, an older backend that sends no `nextStep`, or a value this bundle
 * does not know. Never fall back to a rule of our own here.
 */
export const nextStepChip = (message: Message): NextStepChip | null => {
  const value = message.nextStep;
  if (typeof value !== 'string' || !Object.hasOwn(CHIPS, value)) return null;
  return CHIPS[value];
};
