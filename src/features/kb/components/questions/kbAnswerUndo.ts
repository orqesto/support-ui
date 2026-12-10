import { kbRef } from '@/features/kb/lib/kbConsolidation';
import type {
  KbUndoBlock,
  KbUndoBlockReason,
  KbUndoNotChecked,
} from '@/features/kb/services/kbEngine.types';

const REASON: Record<Exclude<KbUndoBlockReason, 'personal_data'>, string> = {
  changed_after: 'was changed by someone after your answer',
  gone: 'no longer exists',
  text_redacted: 'had its text removed (personal data), so it cannot be put back',
  not_in_case: 'is no longer in that case',
};

/*
 * A `personal_data` block: the backend's own words (`undoBlockedMessage`) are shown when it sent
 * them, so the two never drift. The fallback below repeats them (BE kbPersonalDataReasons.ts,
 * UNDO_*_BLOCK) for an answer that carried no message.
 */
const PERSONAL_DATA_BLOCK =
  'the text it would put back contains personal data about an identifiable person';
const UNCHECKED = 'the text it would put back could not be checked for personal data';
const NOT_CHECKED_BLOCK: Record<KbUndoNotChecked, string> = {
  unreadable: UNCHECKED,
  unchecked: `${UNCHECKED}: the AI check did not answer. Try again later`,
  unreadableAnswer: `${UNCHECKED}: the AI's answer about it could not be read. Try again later`,
  waitingForAi: `${UNCHECKED}: no AI is set up in this workspace. It is checked once AI is set up`,
};
/** The AI's own causes first: "try again later" is the advice that can help (as the backend). */
const NOT_CHECKED_ORDER: KbUndoNotChecked[] = ['unchecked', 'unreadableAnswer', 'waitingForAi'];

const personalDataFallback = (blocked: KbUndoBlock[]): string => {
  const personal = blocked.filter((block) => block.reason === 'personal_data');
  const other = blocked.some((block) => block.reason !== 'personal_data');
  // A check that could not run is said as one only when no block found real personal data.
  let why = PERSONAL_DATA_BLOCK;
  if (personal.every((block) => block.unreadable === true)) {
    const whys = new Set(personal.map((block) => block.notChecked ?? 'unreadable'));
    why = NOT_CHECKED_BLOCK[NOT_CHECKED_ORDER.find((cause) => whys.has(cause)) ?? 'unreadable'];
  }
  return other
    ? `Nothing was undone: some entries changed after this answer, and ${why}.`
    : `Nothing was undone: ${why}.`;
};

/**
 * "#KB-12 was changed by someone after your answer." for each blocking entry. A list with personal
 * data in it says so in the server's words (`serverMessage`), or the same words made here, then
 * names the entries.
 */
export const undoBlockedText = (blocked: KbUndoBlock[], serverMessage?: string): string => {
  if (blocked.some((block) => block.reason === 'personal_data')) {
    const message = serverMessage?.trim() ? serverMessage.trim() : personalDataFallback(blocked);
    const refs = blocked.map((block) => kbRef(block.publicId, block.entryId)).join(', ');
    return `${message} ${blocked.length === 1 ? 'Entry' : 'Entries'}: ${refs}.`;
  }
  return `Nothing was undone. ${blocked
    .map(
      (block) =>
        `${kbRef(block.publicId, block.entryId)} ${REASON[block.reason as keyof typeof REASON] ?? 'cannot be put back'}.`
    )
    .join(' ')}`;
};

export const UNDO_REFUSAL_TEXT = {
  not_answered: 'This question was not answered here, so there is nothing to undo.',
  already_undone: 'This answer was already undone.',
  other: 'This answer cannot be undone.',
} as const;

export const UNDO_FORBIDDEN_TEXT = 'Only the person who answered, or an admin, can undo this.';
