/**
 * The kinds of personal data the backend's KB check names on a document or entry it holds back, in words
 * an admin reads. An unknown kind (a newer backend) is shown as "personal details", never dropped.
 */
const KIND_WORDS: Record<string, string> = {
  dateOfBirth: 'date of birth',
  medicalRecordId: 'medical record number',
  patientId: 'patient ID',
  memberId: 'member ID',
  policyNumber: 'policy number',
  claimNumber: 'claim number',
  nationalId: 'national ID number',
  healthDetails: 'health details',
  personalDetails: 'personal details',
};

/**
 * The kinds the backend gives when the check could not finish — `unreadable`: its pattern scan
 * could not finish on the text; `unchecked`: the AI check did not answer; `unreadableAnswer`: the
 * AI answered, but its answer about the text could not be read; `waitingForAi`: no AI is set up in
 * the workspace, so it stays held until an AI check clears it. Not kinds of personal data, so
 * they are worded on their own (`personalDataReasonText`), never listed with them.
 */
const UNREADABLE = 'unreadable';
const UNREADABLE_ANSWER = 'unreadableAnswer';
const WAITING_FOR_AI = 'waitingForAi';
const NOT_A_KIND = [UNREADABLE, 'unchecked', UNREADABLE_ANSWER, WAITING_FOR_AI];

/** The kinds as the backend sent them: anything but a list of strings reads as none. */
const kindsOf = (kinds: readonly string[]): string[] =>
  Array.isArray(kinds) ? kinds.filter((kind): kind is string => typeof kind === 'string') : [];

/** "date of birth, health details" — each kind once, in the order given; never "unreadable". */
export const personalDataKindsText = (kinds: readonly string[]): string => {
  const words = kindsOf(kinds)
    .filter((kind) => !NOT_A_KIND.includes(kind))
    .map((kind) =>
      Object.hasOwn(KIND_WORDS, kind) ? KIND_WORDS[kind] : KIND_WORDS.personalDetails
    );
  const unique = [...new Set(words)];
  return unique.length > 0 ? unique.join(', ') : KIND_WORDS.personalDetails;
};

/**
 * True when the scan only says it could not read the text: no personal data was found, so the
 * badge must not say "Contains personal data". Any real kind beside it still counts as found.
 */
export const isUnreadableOnly = (kinds: readonly string[]): boolean => {
  const list = kindsOf(kinds);
  return list.length > 0 && list.every((kind) => NOT_A_KIND.includes(kind));
};

/**
 * Why it is held, as a clause after "Not used in answers: " — the backend's wordings
 * (kbPersonalDataReasons): the kinds found, or why the check could not finish.
 */
export const personalDataReasonText = (kinds: readonly string[]): string =>
  isUnreadableOnly(kinds)
    ? `the text could not be checked for personal data${
        kindsOf(kinds).includes(UNREADABLE)
          ? '. Shorten or simplify it and try again'
          : kindsOf(kinds).includes(UNREADABLE_ANSWER)
            ? ": the AI's answer about it could not be read. Nothing in the text needs to change; try again later"
            : kindsOf(kinds).includes('unchecked')
              ? ': the AI check did not answer. Nothing in the text needs to change; try again later'
              : kindsOf(kinds).includes(WAITING_FOR_AI)
                ? ': no AI is set up in this workspace, and it stays held until an AI check clears it. Nothing in the text needs to change; it is checked once AI is set up'
                : ': the AI check did not answer. Nothing in the text needs to change; try again later'
      }`
    : `it contains ${personalDataKindsText(kinds)} about an identifiable person`;

/** The badge label for a held document or entry: "Could not be checked" when that is all it says. */
export const personalDataLabel = (kinds: readonly string[], short = false): string =>
  isUnreadableOnly(kinds)
    ? 'Could not be checked'
    : short
      ? 'Personal data'
      : 'Contains personal data';
