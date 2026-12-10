import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Documentation } from '@/features/kb';
import type * as KbShellModule from '@/features/kb/shell';

type KbShell = typeof KbShellModule;

/**
 * A document the backend's personal-data check holds back (not used in answers) has its own
 * state: a "Contains personal data" badge with the kinds found, not the generic red "Failed",
 * and whoever may manage documents can open it to see what to fix. Invented documents only.
 */

const listDocumentation = vi.fn<() => Promise<Documentation[]>>();
const getDocumentationContent = vi.fn<(id: number) => Promise<unknown[]>>();
const getDocumentationFormatted =
  vi.fn<(id: number) => Promise<{ contentMarkdown: string | null; sourcePath: string[] | null }>>();
let canManage = true;
/** Only the permission that really opens a held document; any other asked for answers false. */
const OPENS_HELD = 'manage_ai_prompts';

vi.mock('@/features/kb/shell', async (importOriginal) => ({
  ...(await importOriginal<KbShell>()),
  documentationService: {
    listDocumentation: () => listDocumentation(),
    getStats: () => Promise.resolve({ totalDocs: 1, totalChunks: 1, totalReferences: 0 }),
    getProgress: vi.fn(),
    getDocumentationContent: (id: number) => getDocumentationContent(id),
    getDocumentationFormatted: (id: number) => getDocumentationFormatted(id),
  },
}));
vi.mock('@/hooks/useDepartments', () => ({
  useDepartments: () => ({ data: [], teamsEnabled: false }),
}));
vi.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({
    hasPermission: (permission: string) => canManage && permission === OPENS_HELD,
  }),
}));

const { DocumentationList } = await import('../DocumentationList');
const { DocumentationSettings } = await import('../DocumentationSettings');
const { personalDataKindsText } = await import('@/features/kb/shell');

const CHECKED_AT = '2026-12-09T18:00:00.000Z';
/** The visible note, not the badge's screen-reader copy of it. */
const NOT_SR = { ignore: '.sr-only, script, style' };
/** A badge's description (round 20): the note beside it, named by aria-describedby — read once. */
const noteEl = (badge: HTMLElement) =>
  document.getElementById(badge.getAttribute('aria-describedby') ?? '');
/**
 * Round 23: a held document's badge is plain — its reason is the visible text below it, in the
 * DOM once (a note on the badge read it twice to screen readers). Returns that visible reason.
 */
const plainBadgeAndReason = (label: string, reason: string) => {
  const badge = screen.getByText(label);
  expect(badge).not.toHaveAttribute('aria-describedby');
  expect(badge).not.toHaveAttribute('tabindex');
  expect(badge.tagName).not.toBe('BUTTON');
  expect(document.querySelectorAll('.sr-only')).toHaveLength(0);
  const box = screen.getByText(
    (_, el) =>
      el?.tagName === 'DIV' && (el.textContent ?? '').startsWith(reason) && el.children.length <= 1
  );
  expect(document.body.textContent?.split(reason)).toHaveLength(2);
  return box;
};

const doc = (over: Partial<Documentation> = {}): Documentation =>
  ({
    id: 7,
    organizationId: 1,
    departmentIds: [],
    documentType: 'general',
    chunkingStrategy: null,
    allowQuoting: true,
    title: 'intake notes',
    description: null,
    filename: 'intake.md',
    originalFilename: 'intake.md',
    mimeType: 'text/markdown',
    size: 120,
    url: '/uploads/documentation/intake.md',
    status: 'failed',
    processingError:
      'Not used in answers: contains personal data about an identifiable person (dateOfBirth, healthDetails)',
    enabled: true,
    chunkCount: 1,
    timesReferenced: 0,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    personalData: { kinds: ['dateOfBirth', 'healthDetails'], checkedAt: CHECKED_AT },
    ...over,
  }) as Documentation;

const renderList = (docs: Documentation[], canOpenHeldDocuments: boolean) => {
  const onViewContent = vi.fn();
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <DocumentationList
        docs={docs}
        selectedDocs={new Set<number>()}
        docProgress={{}}
        onToggleDoc={vi.fn()}
        onToggleAll={vi.fn()}
        onBulkDelete={vi.fn()}
        onViewContent={onViewContent}
        onToggleEnabled={vi.fn()}
        onDeleteClick={vi.fn()}
        canOpenHeldDocuments={canOpenHeldDocuments}
      />
    </QueryClientProvider>
  );
  return { onViewContent };
};

beforeEach(() => {
  canManage = true;
  listDocumentation.mockReset();
  getDocumentationContent.mockReset();
  getDocumentationFormatted.mockReset();
});
afterEach(cleanup);

describe('personalDataKindsText', () => {
  it('names each kind in words, once, in order', () => {
    expect(personalDataKindsText(['dateOfBirth', 'healthDetails', 'dateOfBirth'])).toBe(
      'date of birth, health details'
    );
  });

  it('an unknown kind (a newer backend) reads "personal details", never vanishes', () => {
    expect(personalDataKindsText(['somethingNew'])).toBe('personal details');
    expect(personalDataKindsText([])).toBe('personal details');
  });
});

describe('DocumentationList — a document held back for personal data', () => {
  it('shows its own badge with the kinds, not the generic Failed', () => {
    renderList([doc()], true);
    plainBadgeAndReason(
      'Contains personal data',
      'Not used in answers: it contains date of birth, health details about an identifiable person'
    );
    expect(screen.queryByText('Failed')).toBeNull();
    // The reason in words, not the raw error string.
    expect(
      screen.getByText(/it contains date of birth, health details about an identifiable/, NOT_SR)
    ).toBeInTheDocument();
    // When it was checked, in the same words as on a KB entry.
    expect(
      screen.getByText(/it contains date of birth, health details about an identifiable/, NOT_SR)
    ).toHaveTextContent(/person \(checked on .+\)\./);
    expect(screen.queryByText(/^Error:/)).toBeNull();
    expect(screen.getByText(/Remove it from the file and upload it again\./)).toBeInTheDocument();
    expect(screen.getByText(/Open it to see what to fix\./)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download file' })).toBeInTheDocument();
  });

  it('a synced page: fix it in Confluence, the next sync checks it again', () => {
    renderList([doc({ externalSource: 'confluence:x', originalFilename: 'page' })], true);
    expect(
      screen.getByText(/Remove it from the page in Confluence; the next sync checks it again\./)
    ).toBeInTheDocument();
  });

  it('whoever manages documents can open it: View content calls back with the document', () => {
    const held = doc();
    const { onViewContent } = renderList([held], true);
    fireEvent.click(screen.getByRole('button', { name: 'View content' }));
    expect(onViewContent).toHaveBeenCalledWith(held);
  });

  it('without the permission: the badge and reason show, no View content', () => {
    renderList([doc()], false);
    expect(screen.getByText('Contains personal data')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'View content' })).toBeNull();
    expect(screen.queryByText(/Open it to see what to fix/)).toBeNull();
    // No fix-it steps for someone who cannot open it; a neutral line instead.
    expect(screen.queryByText(/Remove it from the file/)).toBeNull();
    expect(
      screen.getByText(/An admin who manages AI settings can open it and fix it\./)
    ).toBeInTheDocument();
    // The file is not served to them either: no Download that would end in a 404.
    expect(screen.queryByRole('button', { name: 'Download file' })).toBeNull();
  });

  it('CONTROL: a ready document keeps Download for everyone', () => {
    renderList([doc({ personalData: null, status: 'ready', processingError: null })], false);
    expect(screen.getByRole('button', { name: 'Download file' })).toBeInTheDocument();
  });

  it('CONTROL: a document failed for another reason keeps Failed and its error; a manager may open it (backend rule)', () => {
    renderList(
      [doc({ personalData: null, processingError: 'No text content extracted from file' })],
      true
    );
    expect(screen.getByText('Failed')).toBeInTheDocument();
    expect(screen.getByText('Error: No text content extracted from file')).toBeInTheDocument();
    expect(screen.queryByText('Contains personal data')).toBeNull();
    // Round 21: View content follows the same rule as Download (documentReaderGate).
    expect(screen.getByRole('button', { name: 'View content' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download file' })).toBeInTheDocument();
  });

  it('without the permission: neither View content nor Download on a not-ready document', () => {
    renderList(
      [doc({ personalData: null, processingError: 'No text content extracted from file' })],
      false
    );
    expect(screen.queryByRole('button', { name: 'View content' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Download file' })).toBeNull();
  });
});

describe('DocumentationList — a document the check could not finish (round 21)', () => {
  const REASON =
    'Not saved: it could not be checked for personal data (the AI check did not answer). It is checked again automatically.';

  it('reads "Could not be checked yet" with the reason shown ONCE, never Failed or Error', () => {
    renderList(
      [doc({ personalData: null, personalDataUnchecked: true, processingError: REASON })],
      true
    );
    expect(screen.getByText('Could not be checked yet')).toBeInTheDocument();
    expect(screen.queryByText('Failed')).toBeNull();
    expect(screen.queryByText(/^Error:/)).toBeNull();
    expect(screen.getByText(REASON, NOT_SR)).not.toHaveClass('text-destructive');
    // Round 22: once — visible text read in order; no tooltip or screen-reader copy beside it.
    expect(screen.getAllByText(REASON)).toHaveLength(1);
  });

  it('round 22: a held document waiting for AI is "Could not be checked yet", never Failed', () => {
    const held =
      'Not saved: it was held back before and waits for its personal-data check (no AI is set up). It is checked again automatically.';
    renderList(
      [doc({ personalData: null, personalDataUnchecked: true, processingError: held })],
      true
    );
    expect(screen.getByText('Could not be checked yet')).toBeInTheDocument();
    expect(screen.queryByText('Failed')).toBeNull();
    expect(screen.queryByText(/^Error:/)).toBeNull();
  });

  it('round 22: a long file whose check goes on reads "Being checked", not "could not be checked"', () => {
    const going =
      'Not saved: it is still being checked for personal data (a long file: the check goes on by itself).';
    renderList(
      [
        doc({
          personalData: null,
          personalDataUnchecked: true,
          personalDataCheckContinues: true,
          processingError: going,
        }),
      ],
      true
    );
    expect(screen.getByText('Being checked')).toBeInTheDocument();
    expect(screen.queryByText('Could not be checked yet')).toBeNull();
    // Round 23: the FE's words for it, once — not the server's "Not saved: …" beside "Being checked".
    expect(
      screen.getAllByText(
        'Large file: the personal-data check continues in parts; it is not used in answers until checked.'
      )
    ).toHaveLength(1);
    expect(screen.queryByText(going)).toBeNull();
    expect(screen.queryByText(/Not saved/)).toBeNull();
  });

  it('round 22: kind "unreadableAnswer" says the AI\'s answer could not be read — not a kind found, not "did not answer"', () => {
    renderList(
      [doc({ personalData: { kinds: ['unreadableAnswer'], checkedAt: CHECKED_AT } })],
      true
    );
    plainBadgeAndReason(
      'Could not be checked',
      "Not used in answers: the text could not be checked for personal data: the AI's answer about it could not be read. Nothing in the text needs to change; try again later"
    );
    expect(screen.queryByText(/personal details/)).toBeNull();
    expect(screen.queryByText(/did not answer/)).toBeNull();
  });

  it('personal-data kind "unchecked" says the AI did not answer: nothing to change', () => {
    renderList([doc({ personalData: { kinds: ['unchecked'], checkedAt: CHECKED_AT } })], true);
    plainBadgeAndReason(
      'Could not be checked',
      'Not used in answers: the text could not be checked for personal data: the AI check did not answer. Nothing in the text needs to change; try again later'
    );
  });
});

describe('DocumentationList — round 19: badges explained, and "Not yet checked"', () => {
  it('round 23: the personal-data badge is plain — its reason is the visible text below, read once', () => {
    renderList([doc()], true);
    const badge = screen.getByText('Contains personal data');
    expect(badge.tagName).toBe('SPAN');
    expect(badge).not.toHaveAttribute('title');
    expect(badge).not.toHaveAttribute('role');
    expect(badge).not.toHaveTextContent('Not used in answers');
    plainBadgeAndReason(
      'Contains personal data',
      'Not used in answers: it contains date of birth, health details about an identifiable person'
    );
  });

  it('a ready document with no check yet reads "Not yet checked", explained', async () => {
    renderList(
      [
        doc({
          status: 'ready',
          processingError: null,
          personalData: null,
          personalDataWaiting: true,
        }),
      ],
      true
    );
    expect(screen.getByText('Ready')).toBeInTheDocument();
    const badge = screen.getByText('Not yet checked');
    // No visible note says it: the badge keeps its explanation for keyboard and screen readers —
    // round 24: as a real button (a toggletip trigger), not a tabIndex on a role="note" span.
    expect(badge.tagName).toBe('BUTTON');
    expect(badge).toHaveAttribute('type', 'button');
    expect(badge).not.toHaveAttribute('role');
    expect(badge).not.toHaveAttribute('tabindex');
    expect(screen.getByRole('button', { name: 'Not yet checked' })).toBe(badge);
    // Round 23: true for a document stored before the check too, not only one added without AI.
    const words =
      'Not checked for personal data yet (stored before the check, or added while no AI was set up). It is used in answers and checked automatically.';
    expect(noteEl(badge)).toHaveTextContent(words);
    expect(document.querySelectorAll('.sr-only')).toHaveLength(1);
    fireEvent.focus(badge);
    expect(await screen.findByRole('tooltip')).toHaveTextContent(words);
    expect(screen.queryByText(/Added while no AI/)).toBeNull();
  });

  it('CONTROL: a checked ready document (or an older backend) says nothing more', () => {
    renderList(
      [
        doc({
          status: 'ready',
          processingError: null,
          personalData: null,
          personalDataWaiting: false,
        }),
      ],
      true
    );
    renderList([doc({ id: 8, status: 'ready', processingError: null, personalData: null })], true);
    expect(screen.getAllByText('Ready')).toHaveLength(2);
    expect(screen.queryByText('Not yet checked')).toBeNull();
  });
});

describe('DocumentationList — a document the check could not read', () => {
  const unreadable = () => doc({ personalData: { kinds: ['unreadable'], checkedAt: CHECKED_AT } });

  it('says it could not be checked, never "Contains personal data"', () => {
    renderList([unreadable()], true);
    const badge = screen.getByText('Could not be checked');
    // The shield is decoration: the words say it.
    expect(badge.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    plainBadgeAndReason(
      'Could not be checked',
      'Not used in answers: the text could not be checked for personal data. Shorten or simplify it and try again'
    );
    expect(screen.queryByText(/Contains personal data/)).toBeNull();
    expect(screen.queryByText(/about an identifiable person/)).toBeNull();
    expect(
      screen.getByText(/the text could not be checked for personal data/, NOT_SR)
    ).toHaveTextContent(/try again \(checked on .+\)\./);
  });

  it('CONTROL: "unreadable" beside a real kind is personal data, with that kind', () => {
    renderList(
      [doc({ personalData: { kinds: ['unreadable', 'memberId'], checkedAt: CHECKED_AT } })],
      true
    );
    plainBadgeAndReason(
      'Contains personal data',
      'Not used in answers: it contains member ID about an identifiable person'
    );
    expect(screen.queryByText('Could not be checked')).toBeNull();
    // Mixed: the personal-data advice stays.
    expect(screen.getByText(/Remove it from the file and upload it again\./)).toBeInTheDocument();
    expect(screen.queryByText(/shorter or simpler version/)).toBeNull();
  });

  it('advice fits the server: a shorter or simpler version, never "remove it" or "a readable copy"', () => {
    renderList([unreadable()], true);
    expect(
      screen.getByText(
        /Upload a shorter or simpler version of the file; a new upload is checked again\./
      )
    ).toBeInTheDocument();
    expect(screen.queryByText(/readable copy/)).toBeNull();
    expect(screen.queryByText(/Remove it from/)).toBeNull();
    expect(screen.queryByText(/what to fix/)).toBeNull();
  });

  it('a synced page that could not be read: the next sync checks it again, no "remove it"', () => {
    renderList(
      [
        doc({
          externalSource: 'confluence:x',
          originalFilename: 'page',
          personalData: { kinds: ['unreadable'], checkedAt: CHECKED_AT },
        }),
      ],
      true
    );
    expect(
      screen.getByText(
        /Shorten or simplify the page in Confluence; the next sync checks it again\./
      )
    ).toBeInTheDocument();
    expect(screen.queryByText(/Remove it from the page/)).toBeNull();
  });
});

describe('DocumentationList — Download on a failed document', () => {
  const failed = () =>
    doc({ personalData: null, processingError: 'No text content extracted from file' });

  it('without the permission: no Download on any failed document (the backend 404s it)', () => {
    renderList([failed()], false);
    expect(screen.queryByRole('button', { name: 'Download file' })).toBeNull();
  });

  it('without the permission: no Download on a document still processing (only ready is served)', () => {
    renderList([doc({ personalData: null, processingError: null, status: 'processing' })], false);
    expect(screen.queryByRole('button', { name: 'Download file' })).toBeNull();
  });

  it('CONTROL: whoever may open held documents keeps Download on a failed one', () => {
    renderList([failed()], true);
    expect(screen.getByRole('button', { name: 'Download file' })).toBeInTheDocument();
  });
});

describe('DocumentationSettings — opening a held document', () => {
  it('View content opens the held page and shows its text, to see what to fix', async () => {
    listDocumentation.mockResolvedValue([
      doc({ externalSource: 'confluence:x', title: 'pharmacy notes' }),
    ]);
    getDocumentationFormatted.mockResolvedValue({
      contentMarkdown: 'Opening hours.\n\nA customer, born 1 January 1980, asked about refills.',
      sourcePath: null,
    });
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <MemoryRouter>
          <DocumentationSettings />
        </MemoryRouter>
      </QueryClientProvider>
    );
    fireEvent.click(await screen.findByRole('button', { name: 'View content' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText(/born 1 January 1980/)).toBeInTheDocument();
    expect(getDocumentationFormatted).toHaveBeenCalledWith(7);
  });

  it('without the permission: no way to open it', async () => {
    canManage = false;
    listDocumentation.mockResolvedValue([doc()]);
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <MemoryRouter>
          <DocumentationSettings />
        </MemoryRouter>
      </QueryClientProvider>
    );
    expect(await screen.findByText('Contains personal data')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'View content' })).toBeNull();
  });
});

describe('DocumentationSettings — round 23: a "Being checked" document refreshes by itself', () => {
  const renderSettings = () =>
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <MemoryRouter>
          <DocumentationSettings />
        </MemoryRouter>
      </QueryClientProvider>
    );
  const continuing = () =>
    doc({
      personalData: null,
      personalDataUnchecked: true,
      personalDataCheckContinues: true,
      processingError:
        'Not saved: it is still being checked for personal data (a long file: the check goes on by itself).',
    });
  afterEach(() => vi.useRealTimers());

  it('polls the list while a check continues (every 15 s), shows Ready when it ends, then stops', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    listDocumentation.mockResolvedValue([continuing()]);
    renderSettings();
    expect(await screen.findByText('Being checked')).toBeInTheDocument();
    const before = listDocumentation.mock.calls.length;
    listDocumentation.mockResolvedValue([
      doc({ status: 'ready', personalData: null, processingError: null }),
    ]);
    // Round 24: only a continuing check left — not the 3 s pace of an upload being processed.
    await vi.advanceTimersByTimeAsync(3100);
    expect(listDocumentation.mock.calls.length).toBe(before);
    await vi.advanceTimersByTimeAsync(12_000);
    expect(listDocumentation.mock.calls.length).toBeGreaterThan(before);
    expect(await screen.findByText('Ready')).toBeInTheDocument();
    expect(screen.queryByText('Being checked')).toBeNull();
    // Nothing processing or continuing: no more polls.
    const settled = listDocumentation.mock.calls.length;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(listDocumentation.mock.calls.length).toBe(settled);
  });

  it('CONTROL: an upload still processing beside it keeps the 3 s pace', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    listDocumentation.mockResolvedValue([
      continuing(),
      doc({ id: 2, status: 'processing', personalData: null, processingError: null }),
    ]);
    renderSettings();
    expect(await screen.findByText('Being checked')).toBeInTheDocument();
    const before = listDocumentation.mock.calls.length;
    await vi.advanceTimersByTimeAsync(3100);
    expect(listDocumentation.mock.calls.length).toBeGreaterThan(before);
  });

  it('CONTROL: a document that could not be checked (not continuing) is not polled', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    listDocumentation.mockResolvedValue([
      doc({
        personalData: null,
        personalDataUnchecked: true,
        processingError:
          'Not saved: it could not be checked for personal data (the AI check did not answer). It is checked again automatically.',
      }),
    ]);
    renderSettings();
    expect(await screen.findByText('Could not be checked yet')).toBeInTheDocument();
    const before = listDocumentation.mock.calls.length;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(listDocumentation.mock.calls.length).toBe(before);
  });
});
