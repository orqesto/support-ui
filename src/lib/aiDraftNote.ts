/**
 * What an AI draft tells the agent about the note they typed (guided presses only): which parts
 * were kept out of the draft as internal, whether the note could be checked at all, and whether
 * the draft may still repeat something it should not. Shared by the thread composer and the
 * ticket update box.
 */
export type DraftNoteInfo = {
  /** Lines of the note kept out of the draft (each at most 120 characters, "…" when cut). */
  leftOut: string[];
  /** The note was sent but could not be split into "say" and "internal" parts. */
  unchecked: boolean;
  /** The draft may still mention something from the note's background. */
  leakWarning: boolean;
};

type NoteFields = { noteCheck?: unknown; leftOut?: unknown; leakWarning?: unknown };

/**
 * Reads the three fields off a compose response. `noteSent` is whether the agent's note was
 * non-blank: the backend also answers `unchecked` for an empty note, where there is nothing to
 * check, so the warning needs both. Null when there is nothing to show (generate presses, polish,
 * an older backend).
 */
export const readDraftNote = (
  data: NoteFields | null | undefined,
  noteSent: boolean
): DraftNoteInfo | null => {
  if (!data) return null;
  const leftOut = Array.isArray(data.leftOut)
    ? data.leftOut
        .filter((line): line is string => typeof line === 'string' && line.trim() !== '')
        .map((line) => line.trim())
    : [];
  const unchecked = data.noteCheck === 'unchecked' && noteSent;
  // The backend sends it only when true; a boolean false is the same as absent.
  const leakWarning = data.leakWarning === true;
  if (leftOut.length === 0 && !unchecked && !leakWarning) return null;
  return { leftOut, unchecked, leakWarning };
};
