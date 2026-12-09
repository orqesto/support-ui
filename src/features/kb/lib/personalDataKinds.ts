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
  unreadable: 'text that could not be read',
};

/** "date of birth, health details" — each kind once, in the order given. */
export const personalDataKindsText = (kinds: readonly string[]): string => {
  // A field from the backend: anything but a list reads as "personal details".
  const list: readonly unknown[] = Array.isArray(kinds) ? kinds : [];
  const words = list.map((kind) =>
    typeof kind === 'string' && kind in KIND_WORDS ? KIND_WORDS[kind] : KIND_WORDS.personalDetails
  );
  const unique = [...new Set(words)];
  return unique.length > 0 ? unique.join(', ') : KIND_WORDS.personalDetails;
};
