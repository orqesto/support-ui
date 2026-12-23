import { isRecord } from '@/lib/isRecord';
import { readBounded, sourceOf } from './boundedFieldRead';
import type { BoundedField, FieldSource } from './resolvedField';

/**
 * The text of the customer's files in AI drafts (`drafts.draftFileText`, `ai.draft_file_text`,
 * BE 2026-12-21): the switch, how long the stored draft and the chat bot wait for a file that is
 * still being read, and the time limit on picking the parts of a long file.
 */
export const DRAFT_FILE_TEXT_NUMBERS = [
  'waitSeconds',
  'chatWaitSeconds',
  'longFileRankMs',
] as const;
export type DraftFileTextNumber = (typeof DRAFT_FILE_TEXT_NUMBERS)[number];

/** GET `drafts.draftFileText`: the switch and each number with its source and bounds. */
export type DraftFileTextSetting = {
  enabled: { value: boolean; source: FieldSource };
} & Record<DraftFileTextNumber, BoundedField>;

/** PUT /settings/drafts `{ draftFileText }`: only what changed, never empty. */
export type DraftFileTextInput = { enabled?: boolean } & Partial<
  Record<DraftFileTextNumber, number>
>;

/** All four fields as the backend sends them, else undefined (an older backend, a malformed block). */
export const readDraftFileText = (raw: unknown): DraftFileTextSetting | undefined => {
  if (!isRecord(raw) || !isRecord(raw.enabled) || typeof raw.enabled.value !== 'boolean')
    return undefined;
  const waitSeconds = readBounded(raw.waitSeconds);
  const chatWaitSeconds = readBounded(raw.chatWaitSeconds);
  const longFileRankMs = readBounded(raw.longFileRankMs);
  if (!waitSeconds || !chatWaitSeconds || !longFileRankMs) return undefined;
  return {
    enabled: { value: raw.enabled.value, source: sourceOf(raw.enabled.source) },
    waitSeconds,
    chatWaitSeconds,
    longFileRankMs,
  };
};
