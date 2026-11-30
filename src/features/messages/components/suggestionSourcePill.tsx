/** The suggested-reply card's source chips (AiTabPanel): one per source an agent can pick. */
type PillType = 'lead' | 'documentation' | 'similar';

/**
 * v4 `.k-pill`: a 6px-radius source chip, the label in the display face and the rest plain.
 * ⛔ Never `whitespace-nowrap`: a long status ("Keyword rule … · Checked and would have been sent
 * automatically — check-only mode") is one line wider than the panel, and it stretched the whole
 * card past the panel's edge. The pill is at most as wide as the card and its text wraps.
 */
export const PILL =
  'inline-flex items-baseline gap-1 max-w-full h-auto rounded-[6px] border px-2 py-[3px] font-sans text-[11px] font-normal text-left whitespace-normal transition-colors';

export const PILL_BASE: Record<PillType, string> = {
  lead: 'text-ai border-ai-line bg-ai-muted hover:bg-ai-muted hover:text-ai',
  documentation:
    'text-primary border-primary-line bg-primary-muted hover:bg-primary-muted hover:text-primary',
  similar:
    'text-warning border-warning-line bg-warning-muted hover:bg-warning-muted hover:text-warning',
};

/** v4 `.k-pill.on`: the selected source gets a 1.5px border in its own colour. */
export const PILL_ACTIVE: Record<PillType, string> = {
  lead: `${PILL_BASE.lead} border-[1.5px] border-current`,
  documentation: `${PILL_BASE.documentation} border-[1.5px] border-current`,
  similar: `${PILL_BASE.similar} border-[1.5px] border-current`,
};

/** "AI 87%", "PAST REPLY 82% → j@x.net": staging's label and sublabel, v4's two weights. */
export const PillText = ({ option }: { option: { label: string; sublabel?: string } }) => (
  <>
    <b className="flex-none font-display text-[10px] font-semibold tracking-[0.08em]">
      {option.label}
    </b>
    {/* The space is in the text, not only the gap: it is what a screen reader and a copy hear. */}
    {option.sublabel && (
      <span className="min-w-0 [overflow-wrap:anywhere]">{` ${option.sublabel}`}</span>
    )}
  </>
);
