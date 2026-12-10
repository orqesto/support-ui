/**
 * F4 / D5: the eye on a hidden entry UNHIDES it (PATCH /unhide) at every site that used to approve
 * it — the KB table, the mobile card and the detail drawer. Only a REJECTED entry's eye still
 * approves ("Approve again"), as it always said. The service runs through the REAL api-client.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, renderHook, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { apiClient } from '@/lib/api-client';
import { installTransport, ok, routeAbsent } from '@/test/apiTransport';
import { kbService, type KBEntry } from '@/features/kb/services/kb.service';

vi.mock('@/components/admin/DepartmentBadge', () => ({ default: () => null }));

const { KBEntryCard } = await import('../KBEntryCard');
const { KBTableView } = await import('../KBTableView');
const { KBEntryDetail } = await import('../KBEntryDetail');
const { KBStatusBadge } = await import('../KBStatusBadge');
const { useKbUnhide } = await import('../useKbUnhide');

const hiddenEntry: KBEntry = {
  id: 7,
  type: 'qa_pair',
  title: 'Where is my refund?',
  content: 'Question: Where is my refund?\n\nAnswer: 5 days.',
  category: 'support',
  departmentId: null,
  qualityScore: 0.8,
  approved: false,
  hidden: true,
  usageCount: 0,
  createdAt: '2026-09-19T09:00:00.000Z',
  sourceDeleted: false,
  typeData: { question: 'Where is my refund?', answer: '5 days.' },
};
const rejectedEntry: KBEntry = { ...hiddenEntry, rejectedAt: '2026-10-01T00:00:00.000Z' };

const handlers = () => ({
  onView: vi.fn(),
  onApprove: vi.fn(),
  onHide: vi.fn(),
  onUnhide: vi.fn(),
  onReject: vi.fn(),
  onDelete: vi.fn(),
});

let wire: ReturnType<typeof installTransport>;
let current: KBEntry = hiddenEntry;
beforeEach(() => {
  current = hiddenEntry;
  wire = installTransport(apiClient, (request) =>
    request.method === 'GET' && request.path === '/api/knowledge-base/entries/7'
      ? ok(current)
      : routeAbsent(request)
  );
});
afterEach(() => wire.restore());

const sites = {
  table: (entry: KBEntry, props: ReturnType<typeof handlers>) =>
    render(
      <MemoryRouter>
        <KBTableView entries={[entry]} loading={false} canReview {...props} />
      </MemoryRouter>
    ),
  card: (entry: KBEntry, props: ReturnType<typeof handlers>) =>
    render(
      <MemoryRouter>
        <KBEntryCard entry={entry} canReview {...props} />
      </MemoryRouter>
    ),
  drawer: (entry: KBEntry, props: ReturnType<typeof handlers>) =>
    render(
      <MemoryRouter>
        <KBEntryDetail entry={entry} onClose={vi.fn()} canReview {...props} />
      </MemoryRouter>
    ),
};

describe('Unhide is wired to unhide at every site (F4)', () => {
  for (const [site, mount] of Object.entries(sites)) {
    it(`${site}: Unhide calls onUnhide, never onApprove`, async () => {
      const props = handlers();
      mount(hiddenEntry, props);
      fireEvent.click(await screen.findByRole('button', { name: 'Unhide' }));
      expect(props.onUnhide).toHaveBeenCalledWith(7);
      expect(props.onApprove).not.toHaveBeenCalled();
    });

    it(`${site}: a REJECTED entry's eye is Approve again, and still approves`, async () => {
      current = rejectedEntry;
      const props = handlers();
      mount(rejectedEntry, props);
      fireEvent.click(await screen.findByRole('button', { name: 'Approve again' }));
      expect(props.onApprove).toHaveBeenCalledWith(7);
      expect(props.onUnhide).not.toHaveBeenCalled();
    });
  }
});

describe('kbService.unhide through the real api-client', () => {
  it('PATCHes /entries/:id/unhide and reports the state the backend restored', async () => {
    wire.restore();
    wire = installTransport(apiClient, () => ok({ id: 7, approved: true }));
    await expect(kbService.unhide(7)).resolves.toEqual({
      outcome: 'unhidden',
      approved: true,
      personalDataState: {},
    });
    expect(wire.requests[0]).toMatchObject({
      method: 'PATCH',
      path: '/api/knowledge-base/entries/7/unhide',
    });
  });

  it('a backend without the route (Express HTML 404) is "unsupported" — nothing approved', async () => {
    wire.restore();
    wire = installTransport(apiClient, routeAbsent);
    await expect(kbService.unhide(7)).resolves.toEqual({ outcome: 'unsupported' });
    expect(wire.requests.map((request) => request.path)).toEqual([
      '/api/knowledge-base/entries/7/unhide',
    ]);
  });

  it('a JSON 404 from a route that EXISTS (entry gone) is an error, not "unsupported"', async () => {
    wire.restore();
    wire = installTransport(apiClient, () => ({
      status: 404,
      data: { success: false, error: 'Entry not found' },
    }));
    await expect(kbService.unhide(7)).rejects.toThrow('Entry not found');
  });

  it('no `approved` in the answer ⇒ null (the caller re-reads), never a guess', async () => {
    wire.restore();
    wire = installTransport(apiClient, () => ok(null));
    await expect(kbService.unhide(7)).resolves.toEqual({
      outcome: 'unhidden',
      approved: null,
      personalDataState: {},
    });
  });
});

describe('the drawer says the personal-data state in words (keyboard, touch, screen readers)', () => {
  it('held for personal data: the note with the steps is visible text, then Unhide works', async () => {
    current = {
      ...hiddenEntry,
      personalData: { kinds: ['dateOfBirth'], checkedAt: '2026-12-09T10:00:00Z' },
    };
    const props = handlers();
    sites.drawer(current, props);
    const note = await screen.findByTestId('kb-personal-data-note');
    expect(note).toHaveTextContent('it contains date of birth about an identifiable person');
    expect(note).toHaveTextContent('edit that out, then Unhide it');
    fireEvent.click(screen.getByRole('button', { name: 'Unhide' }));
    expect(props.onUnhide).toHaveBeenCalledWith(7);
  });

  it('could not be checked yet: the retry note is visible text', async () => {
    current = { ...hiddenEntry, personalDataUnchecked: { held: true, retryAt: null } };
    sites.drawer(current, handlers());
    expect(await screen.findByTestId('kb-personal-data-note')).toHaveTextContent(
      'The personal-data check could not run yet'
    );
  });

  it('round 23: the reason is in the drawer once — the badge carries no screen-reader copy of the note', async () => {
    for (const [entry, label] of [
      [
        {
          ...hiddenEntry,
          personalData: { kinds: ['dateOfBirth'], checkedAt: '2026-12-09T10:00:00Z' },
        },
        'Contains personal data (date of birth)',
      ],
      [
        { ...hiddenEntry, personalDataUnchecked: { held: true, retryAt: null } },
        'Could not be checked yet',
      ],
      [{ ...hiddenEntry, personalDataWaiting: true }, 'Not yet checked'],
    ] as const) {
      document.body.innerHTML = '';
      current = entry as KBEntry;
      sites.drawer(current, handlers());
      const note = await screen.findByTestId('kb-personal-data-note');
      const words = note.textContent ?? '';
      expect(words.length).toBeGreaterThan(20);
      // The note's words appear in the DOM exactly once: the visible note.
      expect(document.body.textContent?.split(words)).toHaveLength(2);
      expect(screen.getByText(label)).not.toHaveAttribute('aria-describedby');
    }
  });

  it('CONTROL: on the card (no visible note) the badge keeps its explanation for keyboard and screen readers', () => {
    sites.card(
      { ...hiddenEntry, personalDataUnchecked: { held: true, retryAt: null } },
      handlers()
    );
    const badge = screen.getByText('Could not be checked yet');
    expect(badge).toHaveAttribute('tabindex', '0');
    expect(document.getElementById(badge.getAttribute('aria-describedby') ?? '')).toHaveTextContent(
      'The personal-data check could not run yet'
    );
  });

  it('CONTROL: no personal-data state, no note', async () => {
    sites.drawer(hiddenEntry, handlers());
    await screen.findByRole('button', { name: 'Unhide' });
    expect(screen.queryByTestId('kb-personal-data-note')).toBeNull();
  });
});

describe('Unhide clears a "could not be checked yet" hold on the row', () => {
  it('the unhidden row has no personalDataUnchecked left, so no stale chip', async () => {
    wire.restore();
    wire = installTransport(apiClient, () => ok({ id: 7, approved: true }));
    const stale: KBEntry = { ...hiddenEntry, personalDataUnchecked: { held: true, retryAt: null } };
    const other: KBEntry = { ...stale, id: 8 };
    let rows: KBEntry[] = [stale, other];
    const setEntries = (update: KBEntry[] | ((prev: KBEntry[]) => KBEntry[])) => {
      rows = typeof update === 'function' ? update(rows) : update;
    };
    const { result } = renderHook(() =>
      useKbUnhide({
        setEntries,
        reread: vi.fn(),
        onApproveInstead: vi.fn(),
        onFailed: vi.fn(),
      })
    );
    await expect(result.current.unhide(7)).resolves.toBe(true);
    expect(rows[0]).toMatchObject({ hidden: false, approved: true, personalDataUnchecked: null });
    // Only the row unhidden: another held row keeps its state.
    expect(rows[1].personalDataUnchecked).toEqual({ held: true, retryAt: null });
    render(
      <MemoryRouter>
        <KBStatusBadge entry={rows[0]} withProvenance={false} />
      </MemoryRouter>
    );
    expect(screen.getByText('Live')).toBeInTheDocument();
    expect(screen.queryByText('Could not be checked yet')).toBeNull();
  });
});

describe('Unhide takes the personal-data state the backend sends (as the edit response)', () => {
  const unhideWith = async (body: Record<string, unknown>, start: KBEntry = hiddenEntry) => {
    wire.restore();
    wire = installTransport(apiClient, () => ok({ id: 7, approved: true, ...body }));
    let rows: KBEntry[] = [start];
    const setEntries = (update: KBEntry[] | ((prev: KBEntry[]) => KBEntry[])) => {
      rows = typeof update === 'function' ? update(rows) : update;
    };
    const { result } = renderHook(() =>
      useKbUnhide({ setEntries, reread: vi.fn(), onApproveInstead: vi.fn(), onFailed: vi.fn() })
    );
    await expect(result.current.unhide(7)).resolves.toBe(true);
    return rows[0];
  };

  it('"not yet checked" from the unhide answer shows on the badge without a reload', async () => {
    const row = await unhideWith({
      personalData: null,
      personalDataWaiting: true,
      personalDataUnchecked: null,
    });
    expect(row).toMatchObject({ hidden: false, personalDataWaiting: true, personalData: null });
    render(
      <MemoryRouter>
        <KBStatusBadge entry={row} withProvenance={false} />
      </MemoryRouter>
    );
    expect(screen.getByText('Not yet checked')).toBeInTheDocument();
  });

  it('a "could not be checked yet" the backend still reports is kept', async () => {
    const row = await unhideWith({
      personalDataUnchecked: { held: false, retryAt: '2026-12-10T10:00:00Z' },
    });
    expect(row.personalDataUnchecked).toEqual({ held: false, retryAt: '2026-12-10T10:00:00Z' });
  });

  it('CONTROL: an older backend (no fields) or a malformed field leaves the row as before', async () => {
    const waiting: KBEntry = { ...hiddenEntry, personalDataWaiting: true };
    const row = await unhideWith(
      { personalDataWaiting: 'yes', personalDataUnchecked: { held: 'no' } },
      waiting
    );
    expect(row.personalDataWaiting).toBe(true);
    expect(row.personalDataUnchecked).toBeNull();
    expect('personalData' in row).toBe(false);
  });
});

describe('the card keeps the personal-data badge short', () => {
  it('round 20: the header wraps on a narrow screen, the title keeps its room', () => {
    sites.card(
      { ...hiddenEntry, personalDataUnchecked: { held: false, retryAt: null } },
      handlers()
    );
    const title = screen.getByRole('heading', { name: 'Where is my refund?' });
    // jsdom has no layout: the classes that let several badges go to the next line.
    expect(title.parentElement).toHaveClass('flex-wrap');
    expect(title).toHaveClass('flex-1', 'min-w-[8rem]');
  });

  it('a held entry on the card reads "Contains personal data", the kinds in its note', () => {
    sites.card(
      {
        ...hiddenEntry,
        personalData: { kinds: ['dateOfBirth'], checkedAt: '2026-12-09T10:00:00Z' },
      },
      handlers()
    );
    const badge = screen.getByText('Contains personal data');
    expect(badge).not.toHaveTextContent('(date of birth)');
    expect(badge.parentElement?.querySelector(':scope > .sr-only')).toHaveTextContent(
      'date of birth'
    );
  });
});
