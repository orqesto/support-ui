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
 * The kind the backend gives when its scan could not read the text through: not a kind of
 * personal data, so it is worded on its own (`personalDataReasonText`), never listed with them.
 */
const UNREADABLE = 'unreadable';

/** The kinds as the backend sent them: anything but a list of strings reads as none. */
const kindsOf = (kinds: readonly string[]): string[] =>
  Array.isArray(kinds) ? kinds.filter((kind): kind is string => typeof kind === 'string') : [];

/** "date of birth, health details" — each kind once, in the order given; never "unreadable". */
export const personalDataKindsText = (kinds: readonly string[]): string => {
  const words = kindsOf(kinds)
    .filter((kind) => kind !== UNREADABLE)
    .map((kind) =>
      Object.hasOwn(KIND_WORDS, kind) ? KIND_WORDS[kind] : KIND_WORDS.personalDetails
    );
  const unique = [...new Set(words)];
  return unique.length > 0 ? unique.join(', ') : KIND_WORDS.personalDetails;
};

/**
 * Why it is held, as a clause after "Not used in answers: ": "it contains date of birth about an
 * identifiable person", or — when the scan only says it could not read the text — "its text could
 * not be read through for the personal-data check".
 */
export const personalDataReasonText = (kinds: readonly string[]): string => {
  const list = kindsOf(kinds);
  if (list.length > 0 && list.every((kind) => kind === UNREADABLE))
    return 'its text could not be read through for the personal-data check';
  return `it contains ${personalDataKindsText(list)} about an identifiable person`;
};
