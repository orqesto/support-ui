import { useEffect, useId, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { documentationHref } from '@/lib/documentationLink';
import { logger } from '@/lib/logger';
import { messageAiApi, type DocumentPart } from '@/services/message/messageAi.api';

/** The document parts the AI was given for a draft (`sourceDocumentId`, `referencedChunks`). */
export type DraftSourceRef = { documentId: number; chunkIds: number[] };

type State =
  | { status: 'loading' }
  | { status: 'failed' }
  | { status: 'ready'; parts: DocumentPart[] };

/** The document's page, at the first part the draft used; opens beside the thread. */
export const draftSourceHref = (source: DraftSourceRef): string =>
  documentationHref(source.documentId, { chunkId: source.chunkIds[0] });

/**
 * The document parts the AI was given for a draft, as they are in the document, for an agent who cannot
 * read the draft's language (2026-12-02). No AI call. Not a translation, and it says so.
 */
const SourceParts = ({ source }: { source: DraftSourceRef }) => {
  // The backend gives at most 20 parts a call; a draft is given far fewer.
  const wanted = source.chunkIds.slice(0, 20).join(',');
  const [state, setState] = useState<State>({ status: 'loading' });
  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading' });
    messageAiApi
      .getDocumentParts(wanted.split(',').map(Number))
      .then((parts) => {
        if (!cancelled) setState({ status: 'ready', parts });
      })
      .catch((error: unknown) => {
        logger.warn('The draft source could not be loaded', error);
        if (!cancelled) setState({ status: 'failed' });
      });
    return () => {
      cancelled = true;
    };
  }, [wanted]);

  if (state.status === 'loading') {
    return (
      <div role="status" className="flex gap-2 items-center text-[11.5px]">
        <Spinner size={12} />
        Loading the source…
      </div>
    );
  }
  if (state.status === 'failed') {
    return (
      <Alert role="status">The source could not be loaded. Hide and show it to try again.</Alert>
    );
  }
  const elsewhere = source.chunkIds.length - state.parts.length;
  return (
    <>
      <p className="text-[10.5px] italic">
        Document parts given to the AI, not a translation of the draft. The draft may leave things
        out or change them.
      </p>
      {state.parts.map((part) => (
        <blockquote
          key={part.id}
          className="mt-2 pl-2 border-l-2 border-ai-line whitespace-pre-wrap [overflow-wrap:anywhere]"
        >
          {part.title && (
            <b className="block text-[10.5px]">
              {part.title}
              {part.replaced && ' (text from before the document changed)'}
            </b>
          )}
          {part.content}
        </blockquote>
      ))}
      {elsewhere > 0 && (
        <p className="mt-2 text-[10.5px] italic">
          {state.parts.length === 0
            ? 'The parts given to the AI are no longer stored, or you may not read them.'
            : `${elsewhere} more ${elsewhere === 1 ? 'part was' : 'parts were'} given to the AI: no longer stored, or you may not read ${elsewhere === 1 ? 'it' : 'them'}.`}
        </p>
      )}
    </>
  );
};

/** "Show source" under a draft. Its clicks are its own, never the card's insert. */
export const DraftSource = ({ source }: { source: DraftSourceRef }) => {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    // Keys are left alone: the card ignores its children's, and the thread's shortcuts need them.
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions, jsx-a11y/click-events-have-key-events -- only keeps clicks from the card
    <div className="w-full text-left" onClick={(event) => event.stopPropagation()}>
      <Button
        variant="ghost"
        size="sm"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((was) => !was)}
        className="p-0 h-auto text-[10.5px] font-display text-ai hover:text-ai/80 underline"
      >
        {open ? 'Hide source' : 'Show source'}
      </Button>
      {open && (
        <div
          id={id}
          className="overflow-y-auto mt-1 p-3 max-h-80 rounded-xl border border-border cursor-auto text-[12.5px] leading-relaxed text-foreground"
        >
          <SourceParts source={source} />
        </div>
      )}
    </div>
  );
};
