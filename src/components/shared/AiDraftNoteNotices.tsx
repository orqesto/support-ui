import { useState } from 'react';
import type { DraftNoteInfo } from '@/lib/aiDraftNote';

export type { DraftNoteInfo };

export const UNCHECKED_NOTE_COPY =
  'Could not check your note for internal parts — read the draft before sending.';
export const LEAK_WARNING_COPY =
  "This draft may still mention something from your note's background — check it before sending.";

/**
 * The notices under an inserted AI draft about the agent's note. Same element and classes as the
 * "not covered" notice beside it: a fragment of `<p>`s the parent's flex row wraps onto lines.
 */
export function AiDraftNoteNotices({ info }: { info: DraftNoteInfo | null }) {
  // Open for ONE draft: a new draft's info is a new object, so it starts collapsed.
  const [openFor, setOpenFor] = useState<DraftNoteInfo | null>(null);
  if (!info) return null;
  const open = openFor === info;
  const [first, ...rest] = info.leftOut;
  return (
    <>
      {first !== undefined && (
        <p
          className="basis-full order-last text-[11px] text-muted-foreground"
          data-testid="ai-draft-left-out"
        >
          {rest.length === 0 ? (
            `Left out as internal: ${first}`
          ) : (
            <button
              type="button"
              className="text-left underline-offset-2 hover:underline"
              aria-expanded={open}
              onClick={() => setOpenFor(open ? null : info)}
            >
              {open
                ? `Left out as internal: ${info.leftOut.join('; ')}`
                : `Left out as internal: ${first} +${rest.length} more`}
            </button>
          )}
        </p>
      )}
      {info.unchecked && (
        <p
          className="basis-full order-last text-[11px] text-warning"
          data-testid="ai-draft-note-unchecked"
        >
          {UNCHECKED_NOTE_COPY}
        </p>
      )}
      {info.leakWarning && (
        <p
          className="basis-full order-last text-[11px] text-warning"
          data-testid="ai-draft-leak-warning"
        >
          {LEAK_WARNING_COPY}
        </p>
      )}
    </>
  );
}
