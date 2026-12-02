/** What the backend says of a translation the offline translator made (the AI had declined it). */
export type OfflineMark = { factsKept: boolean };

export const offlineMarkOf = (translated: {
  engine?: string;
  factsKept?: boolean;
}): OfflineMark | undefined =>
  translated.engine === 'offline' ? { factsKept: translated.factsKept === true } : undefined;

export const offlineWarning = (mark: OfflineMark): string =>
  mark.factsKept
    ? 'Simple machine translation: the AI declined this text. It may contain mistakes, so check the original before you rely on it, above all for doses and safety.'
    : 'Simple machine translation: the AI declined this text. A number or link differs from the original or can be read two ways, so do not rely on it without checking.';
