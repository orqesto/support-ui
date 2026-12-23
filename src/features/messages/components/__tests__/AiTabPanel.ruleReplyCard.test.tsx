/**
 * The suggested-reply card with a keyword rule's kept reply (check-only mode). Its status line is
 * long — `Keyword rule "…" · Checked and would have been sent automatically — check-only mode` —
 * and, kept on one line, it stretched the card past the panel's right edge (the text, the pill and
 * "Use in reply" were clipped).
 *
 * ⚠️ jsdom computes no layout: these tests pin the classes and the structure that keep the card
 * inside the panel. They do NOT prove what a browser draws. Invented data.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { Message } from '@/types';

const similar = vi.hoisted(() => ({ data: [] as unknown[] }));
const aiDrafts = vi.hoisted(() => ({ off: false }));
vi.mock('@/hooks/useAiConfigured', () => ({ useAiConfigured: () => ({ aiConfigured: true }) }));
vi.mock('@/features/settings/hooks/useAiDraftsOff', () => ({
  useAiDraftsOff: () => ({ off: aiDrafts.off, resolved: true }),
  useRefreshAiDrafts: () => () => undefined,
}));
vi.mock('@/services/message.service', () => ({
  messageService: {
    getSimilarResolvedMessages: () => Promise.resolve({ success: true, data: similar.data }),
  },
}));

import { AiTabPanel } from '../AiTabPanel';
import { SUGGESTION_WOULD_SEND } from '../aiFlagCopy';
import { ghostCaption, insertSourceOf, toGhostOption } from '../messageDetailConstants';
import { useGhostOption } from '../messageDetail/useGhostOption';

const RULE_TEXT = 'Our returns window is 30 days. Start a return at returns.example.com.';
// As the backend stores a PLAIN rule reply (no knowledge base): no confidence, no source ids.
const PLAIN_RULE = {
  answer: RULE_TEXT,
  source: 'keyword_rule',
  keywordRule: { id: 4, name: 'Returns' },
  wouldSend: true,
};
const KB_MATCH = {
  messageId: 0,
  source: 'documentation',
  documentationId: 31,
  documentTitle: 'Shipping times',
  directReply: 'Parcels arrive in 3 to 5 working days.',
  similarity: 0.9,
};

const onGhostClick = vi.fn();
let nextId = 9100;
const renderCard = async (suggestedAnswer: Record<string, unknown>, matches: unknown[] = []) => {
  similar.data = matches;
  const message = {
    id: nextId++,
    sender: 'a@b.example',
    channel: 'email',
    createdAt: '2026-11-23T10:00:00Z',
    metadata: { suggestedAnswer },
  } as unknown as Message;
  render(
    <MemoryRouter>
      <AiTabPanel message={message} section="suggested" onGhostClick={onGhostClick} />
    </MemoryRouter>
  );
  await waitFor(() => expect(screen.queryByText('Loading…')).not.toBeInTheDocument());
  return screen.getByTestId('suggested-reply-card');
};

const classesOf = (element: Element | null): string[] => (element?.className ?? '').split(/\s+/);
const statusPill = () => screen.getByText(new RegExp(SUGGESTION_WOULD_SEND)).parentElement!;
/** The single source pill, found by its label ("KB", "RULE"). */
const statusPillOf = (label: string) => screen.getByText(label, { selector: 'b' }).parentElement!;

describe('suggested-reply card — a long status line stays inside the panel', () => {
  it('the card has one column that cannot grow past the panel', async () => {
    const card = await renderCard(PLAIN_RULE);
    // A grid's default track is as wide as its widest child's unbreakable content.
    expect(classesOf(card)).toEqual(
      expect.arrayContaining(['grid', 'grid-cols-[minmax(0,1fr)]', 'min-w-0'])
    );
  });

  it('the status pill wraps instead of forcing one line, and is no wider than the card', async () => {
    await renderCard(PLAIN_RULE);
    const pill = statusPill();
    expect(pill).toHaveTextContent(`RULE Keyword rule "Returns" · ${SUGGESTION_WOULD_SEND}`);
    expect(classesOf(pill)).not.toContain('whitespace-nowrap');
    expect(classesOf(pill)).toEqual(expect.arrayContaining(['max-w-full', 'whitespace-normal']));
    // The words are the flex item that gives way; the label keeps its width.
    expect(classesOf(pill.querySelector('span'))).toContain('min-w-0');
    expect(classesOf(pill.querySelector('b'))).toContain('flex-none');
    expect(classesOf(pill.parentElement)).toContain('min-w-0');
  });

  it('a source pill under the reply wraps too, and takes at most half its row', async () => {
    await renderCard(PLAIN_RULE, [KB_MATCH]);
    const sources = screen.getByTestId('suggested-reply-sources');
    const pill = within(sources).getByText('KB').parentElement;
    expect(classesOf(pill)).not.toContain('whitespace-nowrap');
    expect(classesOf(pill)).toEqual(expect.arrayContaining(['max-w-[50%]', 'whitespace-normal']));
    expect(classesOf(pill?.parentElement ?? null)).toEqual(expect.arrayContaining(['min-w-0']));
  });

  it('"Use in reply" keeps its size; the heading beside it is what gives way', async () => {
    const card = await renderCard(PLAIN_RULE);
    const button = within(card).getByRole('button', { name: 'Use in reply' });
    expect(classesOf(button)).toEqual(expect.arrayContaining(['flex-none', 'whitespace-nowrap']));
    expect(classesOf(screen.getByText('Suggested reply'))).toEqual(
      expect.arrayContaining(['flex-1', 'min-w-0'])
    );
  });
});

/**
 * A plain rule reply uses no knowledge base and carries no confidence: its pill is RULE and the
 * rule's name — no "KB", no percentage. A "KB 90%" pill beside it is ANOTHER source the agent can
 * pick (a knowledge-base entry matched to the customer's email), with its own text.
 */
describe('suggested-reply card — a plain rule reply and a knowledge-base match', () => {
  it('a plain rule reply alone: no KB label and no percentage anywhere on the card', async () => {
    const card = await renderCard(PLAIN_RULE);
    expect(card).not.toHaveTextContent(/\bKB\b/);
    expect(card).not.toHaveTextContent(/\d+\s?%/);
  });

  it('with a knowledge-base match: the rule reply is the one reply, "KB 90%" a source with its own text', async () => {
    const card = await renderCard(PLAIN_RULE, [KB_MATCH]);
    expect(within(card).queryByRole('group')).not.toBeInTheDocument();
    const rule = within(card).getByText('RULE').parentElement;
    expect(rule).not.toHaveTextContent(/%/);
    expect(card).toHaveTextContent(RULE_TEXT);
    expect(card).not.toHaveTextContent(KB_MATCH.directReply);
    const sources = screen.getByTestId('suggested-reply-sources');
    expect(within(sources).getByRole('button', { name: 'Insert KB 90%' })).toBeInTheDocument();
    expect(sources).toHaveTextContent(KB_MATCH.directReply);
    // The source line ends with the title: a match with `messageId: 0` printed a stray "0".
    expect(sources).toHaveTextContent(/Shipping times$/);
  });
});

/**
 * A "Template + KB" rule's reply is stored with its knowledge answer's source and confidence, and
 * the rule that kept it. It is the rule's reply: RULE and the rule's name, the percentage said to
 * be the knowledge's — it read "AI 90%" with no rule named, and vanished with AI drafts off.
 */
describe("suggested-reply card — a rule's reply with a knowledge answer", () => {
  // As the backend stores it: the answer's source, never `keyword_rule`.
  const KB_RULE = {
    answer: RULE_TEXT,
    confidence: 0.9,
    source: 'knowledge_base_doc',
    referencedKBId: 31,
    keywordRule: { id: 4, name: 'Returns' },
    wouldSend: true,
  };
  const DOCS_RULE = { ...KB_RULE, source: 'documentation', referencedChunks: [7] };
  const pillWords = `RULE Keyword rule "Returns" · KB · ${SUGGESTION_WOULD_SEND}`;
  const withDrafts = async (off: boolean, run: () => Promise<void>) => {
    aiDrafts.off = off;
    try {
      await run();
    } finally {
      aiDrafts.off = false;
    }
  };

  it("the pill names the rule and says the percentage is the knowledge base's", async () => {
    const card = await renderCard(KB_RULE);
    expect(statusPill()).toHaveTextContent(pillWords);
    expect(card).not.toHaveTextContent(/\bAI\b/);
  });

  it('a rule reply written from the documentation: DOCS 90%', async () => {
    await renderCard(DOCS_RULE);
    expect(statusPill()).toHaveTextContent(
      `RULE Keyword rule "Returns" · DOCS · ${SUGGESTION_WOULD_SEND}`
    );
  });

  it("the thread's ghost: RULE, the rule's name, KB 90% — and counted as knowledge", () => {
    const option = toGhostOption(KB_RULE)!;
    expect(option.label).toBe('RULE');
    expect(ghostCaption(option)).toBe('Keyword rule "Returns" · KB');
    expect(insertSourceOf(option)).toBe('knowledge_base');
    const docs = toGhostOption(DOCS_RULE)!;
    expect(ghostCaption(docs)).toBe('Keyword rule "Returns" · DOCS');
    expect(insertSourceOf(docs)).toBe('documentation');
  });

  // The setting's own promise: "Keyword rules with plain text still send; rules that add a
  // knowledge-base answer do not" — the knowledge answer is model-written.
  it('AI drafts off: hidden like any model-written draft — card and ghost; the KB match stays', async () => {
    await withDrafts(true, async () => {
      const card = await renderCard(KB_RULE, [KB_MATCH]);
      expect(card).not.toHaveTextContent(RULE_TEXT);
      expect(card).not.toHaveTextContent(/RULE|Keyword rule/);
      // The person-written entry is the one option: a hidden draft dedupes nothing.
      expect(statusPillOf('KB')).toHaveTextContent('KB 90%');
      expect(card).toHaveTextContent(KB_MATCH.directReply);
      expect(screen.getByText(/AI drafts are switched off for this workspace/)).toBeInTheDocument();
    });
    const message = { id: 9001, metadata: { suggestedAnswer: KB_RULE } } as unknown as Message;
    // Every render, the first included: never on screen for a moment before the reset.
    const seen: unknown[] = [];
    renderHook(() => {
      const ghost = useGhostOption(message, false);
      seen.push(ghost.ghostOption);
      return ghost;
    });
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((option) => option === null)).toBe(true);
  });

  it('CONTROL: AI drafts off, a plain rule reply is still offered — card and ghost', async () => {
    await withDrafts(true, async () => {
      const card = await renderCard(PLAIN_RULE, [KB_MATCH]);
      expect(card).toHaveTextContent(RULE_TEXT);
      expect(within(card).getByText(/Keyword rule "Returns"/)).toBeInTheDocument();
    });
    const message = { id: 9003, metadata: { suggestedAnswer: PLAIN_RULE } } as unknown as Message;
    const ghost = renderHook(() => useGhostOption(message, false));
    expect(ghost.result.current.ghostOption?.answer).toBe(RULE_TEXT);
  });

  it('CONTROL: AI drafts on, the knowledge rule reply is the ghost', () => {
    const message = { id: 9004, metadata: { suggestedAnswer: KB_RULE } } as unknown as Message;
    const ghost = renderHook(() => useGhostOption(message, true));
    expect(ghost.result.current.ghostOption?.answer).toBe(RULE_TEXT);
  });

  it('the entry it was written from is not offered again; the reply keeps its title and link', async () => {
    const card = await renderCard(KB_RULE, [KB_MATCH]);
    expect(screen.queryByRole('button', { name: 'Insert KB 90%' })).not.toBeInTheDocument();
    // The twin was the only match: no sources list at all.
    expect(screen.queryByTestId('suggested-reply-sources')).not.toBeInTheDocument();
    expect(within(card).queryByRole('group')).not.toBeInTheDocument();
    expect(statusPill()).toHaveTextContent(pillWords);
    // The agent's way to open the entry went with the dropped match: it is on the reply now.
    const link = within(card).getByRole('link', { name: 'Shipping times' });
    expect(link).toHaveAttribute('href', '/knowledge-base?id=31');
  });

  it('CONTROL: no match for its entry — no link is invented', async () => {
    const card = await renderCard(KB_RULE);
    expect(within(card).queryByRole('link')).not.toBeInTheDocument();
  });

  it('an answer combined from several entries is another text: still offered', async () => {
    const combined = {
      ...KB_MATCH,
      directReply: 'Combined: 3 to 5 working days, tracked.',
      references: [
        { documentationId: 31, documentTitle: 'Shipping times', similarity: 0.9 },
        { documentationId: 40, documentTitle: 'Tracking', similarity: 0.8 },
      ],
    };
    const card = await renderCard(KB_RULE, [combined]);
    expect(card).toHaveTextContent(RULE_TEXT);
    expect(screen.getByRole('button', { name: 'Insert KB 90%' })).toBeInTheDocument();
    expect(screen.getByTestId('suggested-reply-sources')).toHaveTextContent(combined.directReply);
  });

  it('only the twin is dropped: a second match of the same entry stays', async () => {
    await renderCard(KB_RULE, [KB_MATCH, { ...KB_MATCH, similarity: 0.7 }]);
    expect(screen.queryByRole('button', { name: 'Insert KB 90%' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Insert KB 70%' })).toBeInTheDocument();
  });

  it('a documentation answer only filled a gap from the entry: its KB pill stays', async () => {
    // An AI answer written mainly from a document, naming a gap-filling entry.
    const { keywordRule: _rule, ...docsDraft } = DOCS_RULE;
    await renderCard(docsDraft, [KB_MATCH]);
    expect(screen.getByRole('button', { name: 'Insert KB 90%' })).toBeInTheDocument();
  });

  it("the same for a rule's reply written from the documentation", async () => {
    await renderCard({ ...DOCS_RULE, referencedKBId: 31 }, [KB_MATCH]);
    expect(screen.getByRole('button', { name: 'Insert KB 90%' })).toBeInTheDocument();
  });

  it('CONTROL: another knowledge-base entry is still offered beside it', async () => {
    await renderCard(KB_RULE, [{ ...KB_MATCH, documentationId: 32 }]);
    expect(screen.getByRole('button', { name: 'Insert KB 90%' })).toBeInTheDocument();
  });

  it('CONTROL: a past reply whose message id equals the entry id is still offered', async () => {
    await renderCard(KB_RULE, [
      { messageId: 31, source: 'message', directReply: 'Hello, yes.', similarity: 0.8 },
    ]);
    expect(screen.getByRole('button', { name: /^Insert PAST REPLY 80%/ })).toBeInTheDocument();
  });

  it("CONTROL: the same answer with no rule is the AI's: labelled AI, hidden with drafts off", async () => {
    const { keywordRule: _rule, ...aiDraft } = KB_RULE;
    await renderCard(aiDraft);
    expect(statusPill()).toHaveTextContent(`AI ${SUGGESTION_WOULD_SEND}`);
    expect(ghostCaption(toGhostOption(aiDraft)!)).toBe('AI suggestion');
    const message = { id: 9002, metadata: { suggestedAnswer: aiDraft } } as unknown as Message;
    expect(renderHook(() => useGhostOption(message, false)).result.current.ghostOption).toBeNull();
  });

  it('CONTROL: a plain rule reply reads as before', async () => {
    await renderCard(PLAIN_RULE);
    expect(statusPill()).toHaveTextContent(
      `RULE Keyword rule "Returns" · ${SUGGESTION_WOULD_SEND}`
    );
    expect(ghostCaption(toGhostOption(PLAIN_RULE)!)).toBe('Keyword rule "Returns"');
    // Counted as the rule's own text — not as a past reply ('message').
    onGhostClick.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Use in reply' }));
    expect(onGhostClick).toHaveBeenCalledWith(RULE_TEXT, 'keyword_rule', undefined);
    expect(insertSourceOf(toGhostOption(PLAIN_RULE)!)).toBe('keyword_rule');
  });
});

describe('suggested-reply card — a rule the meaning check did not confirm', () => {
  const DECLINED = { ...PLAIN_RULE, wouldSend: undefined, suggestedOnly: true, declined: true };

  it('says why on its own line under the pill', async () => {
    const card = await renderCard({ ...DECLINED, declinedWhy: 'asks for a refund, not tracking' });
    expect(within(card).getByText(/^RULE$/)).toBeInTheDocument();
    expect(card).toHaveTextContent('Keyword rule "Returns" · not confirmed by the check');
    const why = within(card).getByTestId('declined-why');
    expect(why.tagName).toBe('P');
    expect(classesOf(why)).toContain('text-muted-foreground');
    // Screen readers hear where the line comes from, not only the bare reason.
    expect(why).toHaveTextContent(
      'Why the check did not confirm it: asks for a refund, not tracking'
    );
    expect(classesOf(within(why).getByText(/^Why the check did not confirm it:/))).toContain(
      'sr-only'
    );
    // The reason follows the status pill in the document.
    expect(
      statusPillOf('RULE').compareDocumentPosition(why) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it('with sources under it: the reason shows once, for the declined rule, never on a source', async () => {
    const card = await renderCard({ ...DECLINED, declinedWhy: 'asks for a refund, not tracking' }, [
      KB_MATCH,
    ]);
    expect(within(card).getByTestId('declined-why')).toHaveTextContent(
      'Why the check did not confirm it: asks for a refund, not tracking'
    );
    expect(screen.getAllByTestId('declined-why')).toHaveLength(1);
    const sources = screen.getByTestId('suggested-reply-sources');
    expect(within(sources).queryByTestId('declined-why')).not.toBeInTheDocument();
  });

  it('control: suggestedOnly + wouldSend without declined shows no warning and no reason line', async () => {
    const card = await renderCard({
      ...PLAIN_RULE,
      suggestedOnly: true,
      declinedWhy: 'left over from an older draft',
    });
    expect(card).not.toHaveTextContent('not confirmed by the check');
    expect(within(card).queryByTestId('declined-why')).not.toBeInTheDocument();
  });

  it("the thread's draft bubble caption carries the same warning (declined only)", () => {
    expect(ghostCaption(toGhostOption(DECLINED)!)).toBe(
      'Keyword rule "Returns" · not confirmed by the check'
    );
    expect(ghostCaption(toGhostOption({ ...DECLINED, declined: undefined })!)).toBe(
      'Keyword rule "Returns"'
    );
    expect(
      ghostCaption(toGhostOption({ ...PLAIN_RULE, suggestedOnly: true, declinedWhy: 'x' })!)
    ).toBe('Keyword rule "Returns"');
    // an AI draft never takes the words, whatever its record says
    expect(
      ghostCaption(
        toGhostOption({ answer: 'Hi', source: 'documentation', declined: true } as never)!
      )
    ).not.toContain('not confirmed');
  });

  it('the draft caption warns when the team is only copied on the mail (ccCheck)', () => {
    const warn = "You're only in Cc — check this is for us";
    for (const ccCheck of ['asked', 'unchecked'] as const) {
      expect(
        ghostCaption(toGhostOption({ answer: 'Hi', source: 'documentation', ccCheck } as never)!)
      ).toContain(warn);
    }
    // control: no ccCheck leaves the caption as it was
    expect(ghostCaption(toGhostOption({ answer: 'Hi', source: 'similar_ticket' } as never)!)).toBe(
      'AI suggestion'
    );
  });

  it('the thread ghost of a stored draft keeps fileAbsenceWarning (only when true)', () => {
    const warned = { answer: 'Hi', source: 'documentation', fileAbsenceWarning: true };
    expect(toGhostOption(warned as never)).toMatchObject({ fileAbsenceWarning: true });
    const plain = { answer: 'Hi', source: 'documentation', fileAbsenceWarning: false };
    expect(toGhostOption(plain as never)).not.toHaveProperty('fileAbsenceWarning');
  });

  it('the stored draft shows the Cc-only warning only with ccCheck', async () => {
    const card = await renderCard({ answer: 'Hi', source: 'documentation', ccCheck: 'unchecked' });
    expect(within(card).getByTestId('cc-only-warning')).toHaveTextContent(
      "You're only in Cc — check this is for us"
    );
  });

  it('control: a stored draft without ccCheck shows no Cc-only warning', async () => {
    const card = await renderCard({ answer: 'Hi', source: 'documentation' });
    expect(within(card).queryByTestId('cc-only-warning')).not.toBeInTheDocument();
    expect(within(card).queryByTestId('file-absence-warning')).not.toBeInTheDocument();
  });

  it('the stored draft shows the attached-file warning with fileAbsenceWarning', async () => {
    const card = await renderCard({
      answer: 'Hi',
      source: 'documentation',
      fileAbsenceWarning: true,
    });
    expect(within(card).getByTestId('file-absence-warning')).toHaveTextContent('This draft says something is missing from the attached file; check the file before sending.');
  });

  it('shows no empty line when the reason is missing or blank', async () => {
    const card = await renderCard({ ...DECLINED, declinedWhy: '   ' });
    expect(card).toHaveTextContent('not confirmed by the check');
    expect(within(card).queryByTestId('declined-why')).not.toBeInTheDocument();
  });
});
