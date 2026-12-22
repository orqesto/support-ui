import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, MessageSquare } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { documentationHref } from '@/lib/documentationLink';
import { stripHtml } from '@/lib/stripHtml';
import type { ChunkReference, KBAttachment, KBReference } from '@/types/similarResult';
import { PILL, PILL_BASE, PillText } from './suggestionSourcePill';
import { insertSourceOf, type GhostInsertSource, type KBSourceRef } from './messageDetailConstants';

/** v4's small ghost label, in sentence case rather than the shouting uppercase LABEL. */
export const GHOST_LABEL = 'text-[11px] font-medium text-faint-foreground';

/** One option of the AI tab's suggested-reply card: the stored draft, a past reply, a KB match. */
export type ReplyOption = {
  id: string;
  label: string;
  sublabel?: string;
  /** Why the check did not confirm a rule's kept reply: muted text under the pill. */
  note?: string;
  answer: string;
  type: 'lead' | 'documentation' | 'similar';
  /** The source an insert reports, when it is not the type's default (a KB-written draft). */
  insertSource?: GhostInsertSource;
  documentationId?: number;
  /**
   * Where the source link opens. A KB hit (`source: 'documentation'` from similar-resolved) is a
   * KNOWLEDGE-BASE ENTRY id, opened by `?id=`; `?docId=…#documentation` is the uploaded
   * Documentation tab's own param and opened that empty upload tab instead (demo, 2026-10-14).
   */
  sourceHref?: string;
  documentTitle?: string;
  messageId?: number;
  content?: string;
  subject?: string | null;
  sender?: string;
  references?: KBReference[] | ChunkReference[];
  kbSources?: KBSourceRef[];
  similarity?: number;
  attachments?: KBAttachment[];
};

/**
 * A source's title as the link reads it: no "Q:" prefix, no markup — and NOT cut. It used to be
 * `.slice(0, 80)`, which ended a long title mid-word with no ellipsis ("…already in tr", demo
 * 2026-10-15). The link's CSS `truncate` adds the "…" where the row runs out of room, and the
 * full title goes in its `title` tooltip.
 */
export const sourceTitle = (raw: string | undefined): string | undefined => {
  if (!raw) return undefined;
  // The browser's own parser reads the markup (a one-pass tag regex leaves `<scr<b>ipt>` as
  // `<script>` — CodeQL incomplete-sanitization); its text then loses any stray angle bracket.
  // A DOMParser document is inert: nothing in it loads or runs.
  const parsed = new DOMParser().parseFromString(raw.replace(/^Q:\s*/i, ''), 'text/html');
  const text = (parsed.body.textContent ?? '').replace(/[<>]/g, '').trim();
  if (!text) return undefined;
  return text;
};

/** Where an option came from: its document, its KB entries, the past reply it reuses. */
export function SourceLinks({
  option,
  onViewKBSources,
  onViewLeadSources,
  onViewOriginal,
}: {
  option: ReplyOption;
  onViewKBSources: (option: ReplyOption) => void;
  onViewLeadSources: (option: ReplyOption) => void;
  onViewOriginal: (option: ReplyOption) => void;
}) {
  return (
    <>
      {option.documentationId && (
        <div className="pt-2 border-t border-hair flex items-center gap-1.5 text-[12px] min-w-0">
          <BookOpen className="flex-shrink-0 w-3 h-3 text-muted-foreground" />
          {option.references && option.references.length > 1 ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={(event) => {
                event.stopPropagation();
                onViewKBSources(option);
              }}
              title={sourceTitle(option.documentTitle)}
              className="inline-block min-w-0 max-w-full p-0 h-auto text-[12px] text-primary hover:text-primary/80 truncate"
            >
              {sourceTitle(option.documentTitle) ?? 'View sources'}
            </Button>
          ) : (
            <Link
              to={option.sourceHref ?? documentationHref(option.documentationId)}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(event) => event.stopPropagation()}
              title={sourceTitle(option.documentTitle)}
              className="min-w-0 text-[12px] text-primary hover:text-primary/80 truncate"
            >
              {sourceTitle(option.documentTitle) ?? 'View in Knowledge Base'}
            </Link>
          )}
        </div>
      )}
      {option.kbSources && option.kbSources.length > 0 && !option.documentationId && (
        <div className="pt-2 border-t border-hair flex items-center gap-1.5 text-[12px] min-w-0">
          <BookOpen className="flex-shrink-0 w-3 h-3 text-ai" />
          <Button
            variant="ghost"
            size="sm"
            onClick={(event) => {
              event.stopPropagation();
              onViewLeadSources(option);
            }}
            title={
              option.kbSources.length === 1 ? sourceTitle(option.kbSources[0].title) : undefined
            }
            className="inline-block min-w-0 max-w-full p-0 h-auto text-[12px] text-ai hover:text-ai/80 truncate"
          >
            {option.kbSources.length === 1
              ? (sourceTitle(option.kbSources[0].title) ?? 'View source')
              : `Combined from ${option.kbSources.length} sources (${Math.round((option.kbSources.reduce((sum, source) => sum + source.similarity, 0) / option.kbSources.length) * 100)}%)`}
          </Button>
        </div>
      )}
      {option.messageId !== undefined &&
        option.messageId > 0 &&
        !option.documentationId &&
        !option.kbSources && (
          <div className="pt-2 border-t border-hair flex items-center gap-1.5 text-[12px]">
            <MessageSquare className="flex-shrink-0 w-3 h-3 text-warning" />
            {option.content ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={(event) => {
                  event.stopPropagation();
                  onViewOriginal(option);
                }}
                className="p-0 h-auto text-[12px] text-warning hover:text-warning"
              >
                View original message
              </Button>
            ) : (
              <Link
                to={`/threads/${option.messageId}`}
                onClick={(event) => event.stopPropagation()}
                className="text-[12px] text-warning hover:text-warning"
              >
                View original message
              </Link>
            )}
          </div>
        )}
    </>
  );
}

/**
 * The suggested reply's SOURCES (thread signals 2026-12-22, design §3.4): with the stored draft
 * offered, the past replies and KB matches are listed under it — each insertable on its own and
 * linked where it came from — not offered as alternative replies.
 */
export function SuggestedReplySources({
  sources,
  onGhostClick,
  renderLinks,
}: {
  sources: readonly ReplyOption[];
  onGhostClick?: (answer: string, source: string, attachments?: KBAttachment[]) => void;
  renderLinks: (option: ReplyOption) => ReactNode;
}) {
  return (
    <div
      data-testid="suggested-reply-sources"
      className="grid grid-cols-[minmax(0,1fr)] gap-1.5 min-w-0 rounded-[10px] border border-border bg-card px-3 py-[9px]"
    >
      <span className={GHOST_LABEL}>Sources</span>
      <ul className="grid gap-1.5 min-w-0">
        {sources.map((source) => (
          <li key={source.id} className="grid gap-1 min-w-0">
            <div className="flex items-start gap-2 min-w-0">
              <span className={`${PILL} cursor-default max-w-[50%] ${PILL_BASE[source.type]}`}>
                <PillText option={source} />
              </span>
              <span className="flex-1 min-w-0 line-clamp-2 text-[11.5px] leading-snug text-muted-foreground">
                {stripHtml(source.answer)}
              </span>
              {onGhostClick && (
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={
                    source.sublabel
                      ? `Insert ${source.label} ${source.sublabel}`
                      : `Insert ${source.label}`
                  }
                  onClick={() =>
                    onGhostClick(source.answer, insertSourceOf(source), source.attachments)
                  }
                  className="flex-none h-6 px-2 text-[11px]"
                >
                  Insert
                </Button>
              )}
            </div>
            {renderLinks(source)}
          </li>
        ))}
      </ul>
      {sources.some((source) => source.id.startsWith('sim-') && source.type === 'similar') && (
        <p
          className="text-[10.5px] leading-[1.45] text-faint-foreground"
          data-testid="past-reply-hint"
        >
          A reply sent to another customer. Check it for their name or account details before you
          use it.
        </p>
      )}
    </div>
  );
}
