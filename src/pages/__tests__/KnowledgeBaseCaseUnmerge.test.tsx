/**
 * F4 (KB consolidation #873): Hide / Reject / Delete on a merged CASE row unmerge it — the case
 * goes and its originals come back. That is not what those words usually mean, so the page must
 * confirm first, say what comes back, and re-read the list afterwards (the rows changed).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type * as KbServiceModule from '@/features/kb';
import { kbEntryDetailResponse } from '@/test/kbEntryDetailResponse';

type KBEntry = KbServiceModule.KBEntry;

const getById = vi.fn<(...args: unknown[]) => unknown>();
const getAll = vi.fn<(...args: unknown[]) => unknown>();
const hide = vi.fn<(...args: unknown[]) => unknown>();
const del = vi.fn<(...args: unknown[]) => unknown>();
const unmerge = vi.fn<(...args: unknown[]) => unknown>();
const getCaseOriginals = vi.fn<(...args: unknown[]) => unknown>();
const approve = vi.fn<(...args: unknown[]) => unknown>();
const unhide = vi.fn<(...args: unknown[]) => unknown>();
const toastCalls: Array<{ kind: string; message: string }> = [];
// useCurrentOrgCode reads react-query; these suites render without a QueryClientProvider.
// KB engine Stage 1: the summary is not under test here; unknown opens Live answers.
vi.mock('@/features/kb/components/page/useKbEngineSummary', () => ({
  useKbEngineSummary: () => ({ summary: null, settled: true, nightlyOff: false }),
}));
// No real network calls: "Automatic actions" asks the backend whether its routes exist.
vi.mock('@/features/kb/hooks/useAutoActionsAvailable', () => ({
  useAutoActionsAvailable: () => false,
  resetAutoActionsAvailability: () => undefined,
}));
vi.mock('@/features/kb/components/KbExportButton', () => ({ KbExportButton: () => null }));
vi.mock('@/hooks/useCurrentOrgCode', () => ({ useCurrentOrgCode: () => 'ACM' }));
vi.mock('@/lib/toast', () => ({
  toast: Object.fromEntries(
    ['success', 'info', 'warning', 'error'].map((kind) => [
      kind,
      (message: string) => toastCalls.push({ kind, message }),
    ])
  ),
}));

vi.mock('@/features/kb/services/kb.service', async (importOriginal) => {
  const actual = await importOriginal<typeof KbServiceModule>();
  return {
    ...actual,
    kbService: {
      ...actual.kbService,
      getAll: (...args: unknown[]) => getAll(...args),
      hide: (...args: unknown[]) => hide(...args),
      approve: (...args: unknown[]) => approve(...args),
      unhide: (...args: unknown[]) => unhide(...args),
      delete: (...args: unknown[]) => del(...args),
      getById: (...args: unknown[]) => getById(...args),
    },
  };
});
vi.mock('@/features/kb/services/kbConsolidation.service', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    kbConsolidationService: {
      unmerge: (...args: unknown[]) => unmerge(...args),
      getCaseOriginals: (...args: unknown[]) => getCaseOriginals(...args),
    },
  };
});
vi.mock('@/components/layout/Layout', () => ({
  Layout: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('@/features/kb/components/ConfluenceCatalogSection', () => ({
  ConfluenceCatalogSection: () => null,
}));
vi.mock('@/features/settings/components/DocumentationSettings', () => ({
  DocumentationSettings: () => null,
}));
vi.mock('@/components/shared/MessageSourceFilter', () => ({
  ALL_SOURCES: 'all',
  NO_SOURCE: 'none',
  MessageSourceFilter: () => null,
}));
vi.mock('@/components/admin/DepartmentBadge', () => ({ default: () => null }));
vi.mock('@/hooks/useDepartmentContextKey', () => ({ useDepartmentContextKey: () => '' }));
let canManageKb = true;
vi.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({
    hasPermission: (perm: string) => perm !== 'manage_knowledge_base' || canManageKb,
    isOrgAdmin: false,
  }),
}));
vi.mock('@/hooks/useUiFlags', () => ({
  useUiFlags: () => ({
    isSurfaceVisibleToMe: () => false,
  }),
}));

const { KnowledgeBasePage } = await import('../KnowledgeBasePage');

const caseRow: KBEntry = {
  id: 9,
  type: 'qa_pair',
  title: 'Refunds',
  content: 'Question: Refunds?\nAnswer: 5 days.',
  category: 'support',
  departmentId: null,
  qualityScore: 0.8,
  approved: true,
  hidden: false,
  usageCount: 0,
  createdAt: '2026-09-19T09:00:00.000Z',
  capturedVia: 'consolidation',
};
const plain: KBEntry = { ...caseRow, id: 10, title: 'Plain', capturedVia: 'resolve' };

const page = () =>
  render(
    <MemoryRouter>
      <KnowledgeBasePage />
    </MemoryRouter>
  );

const tableRow = async (title: string) => {
  await screen.findAllByText(title);
  // The list is re-read as its filters settle; a row grabbed mid-way is a detached node.
  await waitFor(() => expect(screen.queryAllByText('Loading...')).toHaveLength(0));
  await new Promise((resolve) => setTimeout(resolve, 0));
  const cells = await screen.findAllByText(title);
  return cells.map((cell) => cell.closest('tr')).find(Boolean) as HTMLElement;
};

beforeEach(() => {
  vi.clearAllMocks();
  toastCalls.length = 0;
  canManageKb = true;
  getById.mockReturnValue(new Promise(() => {}));
  getAll.mockResolvedValue({
    success: true,
    data: {
      entries: [caseRow, plain],
      pagination: { page: 1, limit: 20, total: 2, totalPages: 1 },
    },
  });
  hide.mockResolvedValue({ success: true, data: { unmerged: true, restored: 3 } });
  unmerge.mockResolvedValue({ caseId: 9, restored: 3 });
  // A backend without the originals route: the confirm keeps its generic text.
  getCaseOriginals.mockResolvedValue(null);
  del.mockResolvedValue({ success: true, data: { unmerged: true, restored: 3 } });
});
afterEach(cleanup);

describe('KB page — unmerging a case (F4)', () => {
  it('Hide on a case row asks first, says what comes back, then hides and re-reads the list', async () => {
    page();
    const row = await tableRow('Refunds');
    fireEvent.click(within(row).getByRole('button', { name: 'Hide' }));
    expect(hide).not.toHaveBeenCalled();
    expect(await screen.findByText('Hide this case?')).toBeInTheDocument();
    expect(screen.getByText(/This restores its original entries/)).toBeInTheDocument();
    const callsBefore = getAll.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Undo the merge' }));
    await waitFor(() => expect(hide).toHaveBeenCalledWith(9));
    await waitFor(() => expect(getAll.mock.calls.length).toBeGreaterThan(callsBefore));
    expect(await screen.findByText(/3 original entries are back/)).toBeInTheDocument();
  });

  it('an unmerge that brings nothing back does not say "0 original entries are back"', async () => {
    hide.mockResolvedValue({ success: true, data: { unmerged: true, restored: 0 } });
    page();
    const row = await tableRow('Refunds');
    fireEvent.click(within(row).getByRole('button', { name: 'Hide' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Undo the merge' }));
    expect(
      await screen.findByText('The merge was undone. No original entries were left to bring back.')
    ).toBeInTheDocument();
    expect(screen.queryByText(/0 original/)).not.toBeInTheDocument();
  });

  it('Delete on a case row goes through the same confirm, not the plain delete dialog', async () => {
    page();
    const row = await tableRow('Refunds');
    fireEvent.click(within(row).getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Delete this case?')).toBeInTheDocument();
    expect(screen.queryByText('Delete KB Entry')).not.toBeInTheDocument();
  });

  it('Unmerge calls the unmerge route after confirming', async () => {
    page();
    const row = await tableRow('Refunds');
    fireEvent.click(within(row).getByRole('button', { name: 'Unmerge' }));
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Unmerge' })
    );
    await waitFor(() => expect(unmerge).toHaveBeenCalledWith(9));
  });

  it('a case whose source was removed can still be unmerged (LOW-3)', async () => {
    getAll.mockResolvedValue({
      success: true,
      data: {
        entries: [{ ...caseRow, sourceDeleted: true }, plain],
        pagination: { page: 1, limit: 20, total: 2, totalPages: 1 },
      },
    });
    page();
    const row = await tableRow('Refunds');
    fireEvent.click(within(row).getByRole('button', { name: 'Unmerge' }));
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Unmerge' })
    );
    await waitFor(() => expect(unmerge).toHaveBeenCalledWith(9));
  });

  it('pass 14 LOW-2: a case action that fails (case already unmerged elsewhere) re-reads the list', async () => {
    unmerge.mockRejectedValue(Object.assign(new Error('Server error'), { status: 500 }));
    page();
    const row = await tableRow('Refunds');
    const callsBefore = getAll.mock.calls.length;
    fireEvent.click(within(row).getByRole('button', { name: 'Unmerge' }));
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Unmerge' })
    );
    expect(await screen.findByText('Could not unmerge')).toBeInTheDocument();
    await waitFor(() => expect(getAll.mock.calls.length).toBeGreaterThan(callsBefore));
  });

  it('pass 14 LOW-1 / D5: Unhide on a detached entry UNHIDES it — never approves it', async () => {
    const detached: KBEntry = {
      ...plain,
      id: 11,
      title: 'Detached one',
      approved: false,
      hidden: true,
      consolidation: { state: 'detached', caseId: 9, casePublicId: 'KB-9', caseExists: true },
    };
    getAll.mockResolvedValue({
      success: true,
      data: { entries: [detached], pagination: { page: 1, limit: 20, total: 1, totalPages: 1 } },
    });
    unhide.mockResolvedValue({ outcome: 'unhidden', approved: false });
    page();
    const row = await tableRow('Detached one');
    expect(within(row).getByText('detached from case #KB-9')).toBeInTheDocument();
    fireEvent.click(within(row).getByRole('button', { name: 'Unhide' }));
    await waitFor(() => expect(unhide).toHaveBeenCalledWith(11));
    expect(approve).not.toHaveBeenCalled();
    // Back to what it was before it was hidden: pending stays pending.
    const after = await tableRow('Detached one');
    await waitFor(() => expect(within(after).getByText('Not live yet')).toBeInTheDocument());
    expect(within(after).queryByText(/detached from case/)).not.toBeInTheDocument();
  });

  it('D5: on a backend without the unhide route, Unhide approves NOTHING until "Approve instead" is chosen', async () => {
    getAll.mockResolvedValue({
      success: true,
      data: {
        entries: [{ ...plain, id: 12, title: 'Hidden one', approved: false, hidden: true }],
        pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
      },
    });
    unhide.mockResolvedValue({ outcome: 'unsupported' });
    approve.mockResolvedValue({ success: true, data: null });
    page();
    const row = await tableRow('Hidden one');
    fireEvent.click(within(row).getByRole('button', { name: 'Unhide' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Unhide is not available on this server yet');
    expect(approve).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve instead' }));
    await waitFor(() => expect(approve).toHaveBeenCalledWith(12));
  });

  it('pass 14 MED-1: a case row the viewer may not unmerge offers no Hide / Unmerge / Delete; the plain row keeps them', async () => {
    getAll.mockResolvedValue({
      success: true,
      data: {
        entries: [{ ...caseRow, canUnmerge: false }, plain],
        pagination: { page: 1, limit: 20, total: 2, totalPages: 1 },
      },
    });
    page();
    const row = await tableRow('Refunds');
    for (const name of ['Hide', 'Unmerge', 'Delete', 'Reject']) {
      expect(within(row).queryByRole('button', { name })).not.toBeInTheDocument();
    }
    const plainRow = await tableRow('Plain');
    expect(within(plainRow).getByRole('button', { name: 'Hide' })).toBeInTheDocument();
    expect(within(plainRow).getByRole('button', { name: 'Delete' })).toBeInTheDocument();
  });

  it('pass 14 MED-1 control: canUnmerge true keeps every case action', async () => {
    getAll.mockResolvedValue({
      success: true,
      data: {
        entries: [{ ...caseRow, canUnmerge: true }, plain],
        pagination: { page: 1, limit: 20, total: 2, totalPages: 1 },
      },
    });
    page();
    const row = await tableRow('Refunds');
    for (const name of ['Hide', 'Unmerge', 'Delete']) {
      expect(within(row).getByRole('button', { name })).toBeInTheDocument();
    }
  });

  it('pass 15 LOW-2: a re-read that fails too does not replace why the action failed', async () => {
    unmerge.mockRejectedValue(Object.assign(new Error('Server error'), { status: 500 }));
    page();
    const row = await tableRow('Refunds');
    getAll.mockRejectedValue(new Error('network down'));
    fireEvent.click(within(row).getByRole('button', { name: 'Unmerge' }));
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Unmerge' })
    );
    expect(await screen.findByText('Could not unmerge')).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.getByText('Could not unmerge')).toBeInTheDocument();
    expect(screen.queryByText('Failed to Load')).not.toBeInTheDocument();
  });

  it('pass 15 test gap: an UNAPPROVED case row the viewer may not unmerge offers Approve but not Reject', async () => {
    getAll.mockResolvedValue({
      success: true,
      data: {
        entries: [{ ...caseRow, approved: false, canUnmerge: false }, plain],
        pagination: { page: 1, limit: 20, total: 2, totalPages: 1 },
      },
    });
    page();
    const row = await tableRow('Refunds');
    expect(within(row).getByRole('button', { name: 'Approve' })).toBeInTheDocument();
    expect(within(row).queryByRole('button', { name: 'Reject' })).not.toBeInTheDocument();
  });

  it('pass 16 LOW-2: a 404 (case already removed, e.g. a second click) says "Already unmerged", not a failure', async () => {
    unmerge.mockRejectedValue(
      Object.assign(new Error('Case not found'), {
        status: 404,
        data: { success: false, error: 'Case not found' },
      })
    );
    page();
    const row = await tableRow('Refunds');
    fireEvent.click(within(row).getByRole('button', { name: 'Unmerge' }));
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Unmerge' })
    );
    expect(await screen.findByText('Already unmerged')).toBeInTheDocument();
    expect(screen.queryByText('Could not unmerge')).not.toBeInTheDocument();
  });

  it('pass 16 LOW-1: an answer that arrives after the user opened ANOTHER entry leaves that drawer open', async () => {
    let fail: (error: unknown) => void = () => {};
    unmerge.mockReturnValue(
      new Promise((_resolve, reject) => {
        fail = reject;
      })
    );
    getById.mockImplementation((id) =>
      Promise.resolve(
        kbEntryDetailResponse(
          id === 9
            ? {
                id: 9,
                title: 'Refunds',
                approved: true,
                capturedVia: 'consolidation',
                publicId: 'KB-9',
              }
            : { id: 10, title: 'Plain', approved: true }
        )
      )
    );
    page();
    const row = await tableRow('Refunds');
    fireEvent.click(within(row).getByRole('button', { name: 'View details' }));
    const panel = (await screen.findByRole('heading', { name: 'Entry Details' })).parentElement
      ?.parentElement as HTMLElement;
    fireEvent.click(within(panel).getByRole('button', { name: /Unmerge/ }));
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Unmerge' })
    );
    await waitFor(() => expect(unmerge).toHaveBeenCalledWith(9));
    // While the request runs, the user opens the plain entry instead.
    fireEvent.click(within(await tableRow('Plain')).getByRole('button', { name: 'View details' }));
    fail(Object.assign(new Error('Case not found'), { status: 404 }));
    expect(await screen.findByText('Already unmerged')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Entry Details' })).toBeInTheDocument();
  });

  it('control: Hide on a plain entry hides at once, with no confirm', async () => {
    hide.mockResolvedValue({ success: true, data: null });
    page();
    const row = await tableRow('Plain');
    fireEvent.click(within(row).getByRole('button', { name: 'Hide' }));
    await waitFor(() => expect(hide).toHaveBeenCalledWith(10));
    expect(screen.queryByText('Hide this case?')).not.toBeInTheDocument();
  });
});

/**
 * FE audit H1: a case reached by a `?id=` deep link — the "merged into #KB-9" badge, a bell, a
 * shared URL — is NOT in the list the page loaded (it lives on another tab or page). Everything
 * the drawer knows comes from `GET /entries/:id`, so that path alone must carry the case badge,
 * Unmerge, and the confirm before hide / reject / delete.
 */
describe('KB page — a case opened by deep link only (H1)', () => {
  const deepLink = (id: number) =>
    render(
      <MemoryRouter initialEntries={[`/knowledge-base?id=${id}`]}>
        <KnowledgeBasePage />
      </MemoryRouter>
    );
  const drawer = async () =>
    (await screen.findByRole('heading', { name: 'Entry Details' })).parentElement
      ?.parentElement as HTMLElement;

  beforeEach(() => {
    // The list holds only the plain entry — neither the case nor its original.
    getAll.mockResolvedValue({
      success: true,
      data: { entries: [plain], pagination: { page: 1, limit: 20, total: 1, totalPages: 1 } },
    });
    getById.mockImplementation((id) =>
      Promise.resolve(
        id === 9
          ? kbEntryDetailResponse({
              id: 9,
              title: 'Refunds',
              approved: true,
              capturedVia: 'consolidation',
              publicId: 'KB-9',
            })
          : kbEntryDetailResponse({
              id: 7,
              hidden: true,
              consolidatedInto: 9,
              casePublicId: 'KB-9',
            })
      )
    );
  });

  it('the case shows its badge and Unmerge, and Hide asks before unmerging', async () => {
    deepLink(9);
    const panel = await drawer();
    expect(await within(panel).findByText('Case')).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: /Unmerge/ })).toBeInTheDocument();
    fireEvent.click(within(panel).getByRole('button', { name: /^Hide$/ }));
    expect(await screen.findByText('Hide this case?')).toBeInTheDocument();
    expect(hide).not.toHaveBeenCalled();
  });

  it('Delete on the deep-linked case goes through the unmerge confirm', async () => {
    deepLink(9);
    const panel = await drawer();
    await within(panel).findByText('Case');
    fireEvent.click(within(panel).getByRole('button', { name: /Delete/ }));
    expect(await screen.findByText('Delete this case?')).toBeInTheDocument();
    expect(screen.queryByText('Delete KB Entry')).not.toBeInTheDocument();
  });

  it('pass 14 MED-1: a deep-linked case the viewer may not unmerge offers no Unmerge / Hide / Delete', async () => {
    getById.mockResolvedValue(
      kbEntryDetailResponse({
        id: 9,
        title: 'Refunds',
        approved: true,
        capturedVia: 'consolidation',
        publicId: 'KB-9',
        canUnmerge: false,
      })
    );
    deepLink(9);
    const panel = await drawer();
    await within(panel).findByText('Case');
    for (const name of [/Unmerge/, /^Hide$/, /Delete/, /Reject/]) {
      expect(within(panel).queryByRole('button', { name })).not.toBeInTheDocument();
    }
    expect(within(panel).getByRole('button', { name: /Edit/ })).toBeInTheDocument();
  });

  it('pass 15 LOW-1: Unmerge of a deep-linked case someone else already removed (404) closes its drawer', async () => {
    unmerge.mockRejectedValue(Object.assign(new Error('Case not found'), { status: 404 }));
    deepLink(9);
    const panel = await drawer();
    await within(panel).findByText('Case');
    fireEvent.click(within(panel).getByRole('button', { name: /Unmerge/ }));
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Unmerge' })
    );
    expect(await screen.findByText('Already unmerged')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'Entry Details' })).not.toBeInTheDocument()
    );
  });

  it('pass 16 LOW-4 control: a 403 is a real failure — the drawer stays open and says why', async () => {
    unmerge.mockRejectedValue(
      Object.assign(new Error('Only a moderator covering every department'), { status: 403 })
    );
    deepLink(9);
    const panel = await drawer();
    await within(panel).findByText('Case');
    fireEvent.click(within(panel).getByRole('button', { name: /Unmerge/ }));
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Unmerge' })
    );
    expect(await screen.findByText('Could not unmerge')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Entry Details' })).toBeInTheDocument();
  });

  it('pass 15 LOW-3: the Edit dialog of a case the viewer may not unmerge does not tell them to Unmerge it', async () => {
    getById.mockResolvedValue(
      kbEntryDetailResponse({
        id: 9,
        title: 'Refunds',
        approved: true,
        capturedVia: 'consolidation',
        publicId: 'KB-9',
        canUnmerge: false,
      })
    );
    deepLink(9);
    const panel = await drawer();
    await within(panel).findByText('Case');
    fireEvent.click(within(panel).getByRole('button', { name: /Edit/ }));
    expect(await screen.findByText(/This is a merged case/)).toBeInTheDocument();
    expect(screen.queryByText(/about,\s+Unmerge it/)).not.toBeInTheDocument();
    expect(screen.getByText(/covering every team it serves, or a workspace admin/)).toBeInTheDocument();
  });

  it('a deep-linked merged original reads "merged into #KB-9" and offers no action', async () => {
    deepLink(7);
    const panel = await drawer();
    expect(await within(panel).findByRole('link', { name: 'merged into #KB-9' })).toHaveAttribute(
      'href',
      '/knowledge-base?id=9'
    );
    for (const name of [/Approve/, /Unhide/, /Restore/, /Edit/, /Delete/, /Reject/, /^Hide$/]) {
      expect(within(panel).queryByRole('button', { name })).not.toBeInTheDocument();
    }
  });
});

/** FE pass 17: a case action outlives the page or is sent twice. */
describe('KB page — case action in flight (pass 17)', () => {
  const Where = () => {
    const location = useLocation();
    return <div data-testid="where">{location.pathname}</div>;
  };

  it('LOW-1: an answer that arrives after the user LEFT the page does not pull them back', async () => {
    let done: (value: unknown) => void = () => {};
    unmerge.mockReturnValue(
      new Promise((resolve) => {
        done = resolve;
      })
    );
    getById.mockResolvedValue(
      kbEntryDetailResponse({
        id: 9,
        title: 'Refunds',
        approved: true,
        capturedVia: 'consolidation',
        publicId: 'KB-9',
      })
    );
    render(
      <MemoryRouter initialEntries={['/knowledge-base?id=9']}>
        <Link to="/tickets">Go tickets</Link>
        <Where />
        <Routes>
          <Route path="/knowledge-base" element={<KnowledgeBasePage />} />
          <Route path="/tickets" element={<div>Tickets page</div>} />
        </Routes>
      </MemoryRouter>
    );
    const panel = (await screen.findByRole('heading', { name: 'Entry Details' })).parentElement
      ?.parentElement as HTMLElement;
    await within(panel).findByText('Case');
    fireEvent.click(within(panel).getByRole('button', { name: /Unmerge/ }));
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Unmerge' })
    );
    await waitFor(() => expect(unmerge).toHaveBeenCalledWith(9));
    fireEvent.click(screen.getByText('Go tickets'));
    expect(await screen.findByText('Tickets page')).toBeInTheDocument();
    const readsBefore = getAll.mock.calls.length;
    done({ caseId: 9, restored: 2 });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.getByTestId('where')).toHaveTextContent('/tickets');
    expect(getAll.mock.calls.length).toBe(readsBefore);
    // The page is gone, so its dialog is too — the outcome is still told (pass 18 LOW-1).
    expect(toastCalls).toEqual([{ kind: 'success', message: 'Case unmerged' }]);
  });

  it('LOW-2: a second confirm on a case whose action is still running sends nothing; the first result is shown', async () => {
    let done: (value: unknown) => void = () => {};
    unmerge.mockReturnValue(
      new Promise((resolve) => {
        done = resolve;
      })
    );
    page();
    const row = await tableRow('Refunds');
    for (let click = 0; click < 2; click += 1) {
      fireEvent.click(within(row).getByRole('button', { name: 'Unmerge' }));
      fireEvent.click(
        within(await screen.findByRole('dialog')).getByRole('button', { name: 'Unmerge' })
      );
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    }
    expect(unmerge).toHaveBeenCalledTimes(1);
    done({ caseId: 9, restored: 2 });
    expect(await screen.findByText(/2 original entries are back/)).toBeInTheDocument();
    expect(screen.queryByText('Already unmerged')).not.toBeInTheDocument();
  });

  it("pass 18 LOW-2: a drawer open on one of the case's ORIGINALS closes when the case goes", async () => {
    let done: (value: unknown) => void = () => {};
    unmerge.mockReturnValue(
      new Promise((resolve) => {
        done = resolve;
      })
    );
    const original: KBEntry = {
      ...plain,
      id: 11,
      title: 'Original of nine',
      hidden: true,
      consolidatedInto: 9,
      consolidation: { state: 'merged', caseId: 9, casePublicId: 'KB-9', caseExists: true },
    };
    getAll.mockResolvedValue({
      success: true,
      data: {
        entries: [caseRow, original],
        pagination: { page: 1, limit: 20, total: 2, totalPages: 1 },
      },
    });
    page();
    const row = await tableRow('Refunds');
    fireEvent.click(within(row).getByRole('button', { name: 'Unmerge' }));
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Unmerge' })
    );
    await waitFor(() => expect(unmerge).toHaveBeenCalledWith(9));
    fireEvent.click(
      within(await tableRow('Original of nine')).getByRole('button', { name: 'View details' })
    );
    expect(await screen.findByRole('heading', { name: 'Entry Details' })).toBeInTheDocument();
    done({ caseId: 9, restored: 2 });
    expect(await screen.findByText(/2 original entries are back/)).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'Entry Details' })).not.toBeInTheDocument()
    );
  });

  it('pass 18 LOW-2 control: a drawer on an UNRELATED entry stays open', async () => {
    let done: (value: unknown) => void = () => {};
    unmerge.mockReturnValue(
      new Promise((resolve) => {
        done = resolve;
      })
    );
    page();
    const row = await tableRow('Refunds');
    fireEvent.click(within(row).getByRole('button', { name: 'Unmerge' }));
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Unmerge' })
    );
    await waitFor(() => expect(unmerge).toHaveBeenCalledWith(9));
    fireEvent.click(within(await tableRow('Plain')).getByRole('button', { name: 'View details' }));
    done({ caseId: 9, restored: 2 });
    expect(await screen.findByText(/2 original entries are back/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Entry Details' })).toBeInTheDocument();
  });
});
