import { isRecord } from '@/lib/isRecord';
import { readBounded } from './boundedFieldRead';
import type { BoundedField } from './resolvedField';

/**
 * What counts as a signature image, a logo or banner in a mail footer (`ai.signature_images`): its
 * four limits, their shapes as GET answers and PUT takes them. Same shape as `agentNoteFacts`.
 */
export const SIGNATURE_IMAGES_FIELDS = [
  'repeatConversations',
  'minInlinePerMail',
  'maxLogoBytes',
  'maxSignatureBytes',
] as const;
export type SignatureImagesField = (typeof SIGNATURE_IMAGES_FIELDS)[number];
/** GET `drafts.signatureImages`: each limit with its source and bounds. */
export type SignatureImagesSettings = Record<SignatureImagesField, BoundedField>;
/** PUT `signatureImages`: any non-empty subset; the server merges it over the saved limits. */
export type SignatureImagesInput = Partial<Record<SignatureImagesField, number>>;

/** All four limits, each a whole-number bounded field, or absent (older backend, malformed). */
export const readSignatureImages = (raw: unknown): SignatureImagesSettings | undefined => {
  const read = SIGNATURE_IMAGES_FIELDS.map((key) => [key, readBounded(isRecord(raw) && raw[key])]);
  return read.every(([, field]) => field)
    ? (Object.fromEntries(read) as SignatureImagesSettings)
    : undefined;
};
