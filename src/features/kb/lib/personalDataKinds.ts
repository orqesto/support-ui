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
 * True when the scan only says it could not read the text: no personal data was found, so the
 * badge must not say "Contains personal data". Any real kind beside it still counts as found.
 */
export const isUnreadableOnly = (kinds: readonly string[]): boolean => {
  const list = kindsOf(kinds);
  return list.length > 0 && list.every((kind) => kind === UNREADABLE);
};

/**
 * Why it is held, as a clause after "Not used in answers: ": "it contains date of birth about an
 * identifiable person", or — when the scan only says it could not read the text — "its text could
 * not be read through for the personal-data check".
 */
export const personalDataReasonText = (kinds: readonly string[]): string =>
  isUnreadableOnly(kinds)
    ? 'its text could not be read through for the personal-data check'
    : `it contains ${personalDataKindsText(kinds)} about an identifiable person`;

/** The badge label for a held document or entry: "Could not be read" when that is all it says. */
export const personalDataLabel = (kinds: readonly string[], short = false): string =>
  isUnreadableOnly(kinds)
    ? 'Could not be read'
    : short
      ? 'Personal data'
      : 'Contains personal data';
