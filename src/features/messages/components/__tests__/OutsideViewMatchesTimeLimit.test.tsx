import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { MessageThread } from '@/services/message.service';
import { defaultFilters, type FilterState } from '@/features/messages/stores/messagesStore';

/**
 * "Also found in other views" under the backend's search time limit (owner 2026-12-23): asked
 * with `allowDeadline`, a cut answer shown as maybe incomplete, and a search that ran out of time
 * never asked again on its own — only by "Check again" or a new question.
 */

const getThreads = vi.fn<(...args: unknown[]) => Promise<unknown>>();
vi.mock('@/services/message.service', () => ({
  messageService: { getThreads: (...args: unknown[]) => getThreads(...args) },
}));
vi.mock('@/features/settings/hooks/useAiDraftsOff', () => ({
  useAiDraftsOff: () => ({ off: false, resolved: true }),
  useRefreshAiDrafts: () => () => undefined,
}));
vi.mock('@/hooks/useDepartments', () => ({ useDepartments: () => ({ data: [] }) }));
vi.mock('@/stores/authStore', () => ({ useAuthStore: () => null }));
vi.mock('@/hooks/useCurrentOrgCode', () => ({ useCurrentOrgCode: () => 'COR' }));
vi.mock('@/hooks/useDepartmentContextKey', () => ({ useDepartmentContextKey: () => 'all' }));

import { FAILED_RETRY_MS, OutsideViewMatches, REFRESH_MIN_MS } from '../list/OutsideViewMatches';
import { readThreadsBody } from '@/services/message/threadsReading';
import type { RawThreadsBody } from '@/services/message/message.types';

const thread = (id: number, foundIn?: string, subject = `Order ${id}`): MessageThread =>
  ({
    threadId: `conv_${id}`,
    sender: `customer${id}@shop.example`,
    subject,
    lastMessageAt: new Date().toISOString(),
    foundIn,
    latestMessage: {
      id,
      conversationId: id,
      type: 'inbound',
      subject,
      content: '<p>text</p>',
      channel: 'email',
      status: 'resolved',
      createdAt: new Date().toISOString(),
    },
  }) as unknown as MessageThread;

const answer = (rows: MessageThread[], total = rows.length) => ({
  success: true,
  outsideView: true,
  data: rows,
  pagination: { page: 1, limit: 25, total, totalPages: 1 },
});

/**
 * An answer as the server sends it (`search` with terms/asPhrase, backend readingFor), read by the
 * REAL normaliser the service uses — a hand-made `search` the normaliser would drop proves nothing.
 */
const wire = (
  rows: MessageThread[],
  search: Record<string, unknown> = {},
  extra: Record<string, unknown> = {},
  total = rows.length
) =>
  readThreadsBody(
    {
      ...answer(rows, total),
      search: {
        terms: ['someone@shop.example'],
        asPhrase: false,
        cutShort: [],
        timedOut: false,
        rankedWithin: null,
        walk: null,
        ...search,
      },
      ...extra,
    } as unknown as RawThreadsBody,
    true
  );
/** The page itself ran out of time, as the server says it. */
const pageTimedOut = (rows: MessageThread[] = []) =>
  wire(rows, { timedOut: true }, { timedOut: true });

/** Moves the clock past the refresh window, so the next `refreshKey` move asks at once. */
let clockOffset = 0;
const realNow = Date.now.bind(Date);
let clockSpy: { mockRestore: () => void } | null = null;
const afterRefreshWindow = () => {
  clockOffset += REFRESH_MIN_MS + 1;
  clockSpy ??= vi.spyOn(Date, 'now').mockImplementation(() => realNow() + clockOffset);
};

const filters = (patch: Partial<FilterState> = {}): FilterState => ({
  ...defaultFilters,
  lifecycle: 'needs_us',
  search: 'someone@shop.example',
  ...patch,
});

const section = (
  state: FilterState,
  onJump = vi.fn(),
  onOpen = vi.fn(),
  refreshKey = 'r1',
  enabled = true
) => (
  <MemoryRouter>
    <OutsideViewMatches
      filters={state}
      onJump={onJump}
      onOpen={onOpen}
      refreshKey={refreshKey}
      enabled={enabled}
    />
  </MemoryRouter>
);
const renderSection = (state: FilterState, onJump = vi.fn(), onOpen = vi.fn()) =>
  render(section(state, onJump, onOpen));

// A block body: vitest runs a function RETURNED from beforeEach as a teardown, and `mockReset()`
// returns the mock — so it called getThreads() after each test (hung on a never-settling answer).
beforeEach(() => {
  getThreads.mockReset();
});
afterEach(() => {
  cleanup();
  clockSpy?.mockRestore();
  clockSpy = null;
  clockOffset = 0;
});

describe('OutsideViewMatches and the search time limit', () => {
  // Owner 2026-12-23: this read was sent `fullSearch`, so it ran without the search time limit
  // (~6 s on a heavy search on staging) and then timed out anyway.
  describe('the search time limit', () => {
    it('🔴 asks under the search time limit (allowDeadline), page 1 and "Show more"', async () => {
      getThreads
        .mockResolvedValueOnce(answer([thread(1, 'terminal')], 30))
        .mockResolvedValueOnce(answer([thread(2, 'terminal', 'Page two')], 30));
      renderSection(filters());
      fireEvent.click(await screen.findByRole('button', { name: /Show more/ }));
      await screen.findByText('Page two');
      expect(getThreads.mock.calls[0]?.[5]).toMatchObject({ allowDeadline: true });
      expect(getThreads.mock.calls[1]?.[5]).toMatchObject({ allowDeadline: true });
    });

    it('🔴 an answer the limit cut WITH rows shows them, said to be maybe incomplete', async () => {
      getThreads.mockResolvedValue(
        wire([thread(1, 'terminal', 'Cut but here')], { deadline: true })
      );
      renderSection(filters());
      expect(await screen.findByText('Cut but here')).toBeTruthy();
      expect(
        screen.getByText(/stopped at the search time limit, so it may be incomplete/)
      ).toBeTruthy();
    });

    it('[control] an answer the limit did not cut says nothing about being incomplete', async () => {
      getThreads.mockResolvedValue(answer([thread(1, 'terminal', 'Whole')]));
      renderSection(filters());
      await screen.findByText('Whole');
      expect(screen.queryByText(/may be incomplete/)).toBeNull();
    });

    it('🔴 an answer the limit cut with NO rows is a timeout, not "nothing elsewhere"', async () => {
      getThreads.mockResolvedValue(wire([], { deadline: true }));
      renderSection(filters());
      expect(await screen.findByText(/were not checked: this search took too long/)).toBeTruthy();
    });
  });

  describe('after a timeout', () => {
    it('🔴 says so without "Trying again shortly", and is NOT asked again on its own', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
      try {
        getThreads.mockResolvedValue(pageTimedOut());
        const state = filters();
        const { rerender, container } = render(section(state, vi.fn(), vi.fn(), 'r1'));
        await vi.waitFor(() => expect(container.textContent).toContain('took too long'));
        expect(container.textContent).not.toContain('Trying again shortly');
        await act(async () => {
          await vi.advanceTimersByTimeAsync(FAILED_RETRY_MS * 3);
        });
        // Nor when the list's rows move or the list re-reads.
        rerender(section(state, vi.fn(), vi.fn(), 'r2'));
        rerender(section(state, vi.fn(), vi.fn(), 'r2', false));
        rerender(section(state, vi.fn(), vi.fn(), 'r2', true));
        await act(async () => {
          await vi.advanceTimersByTimeAsync(REFRESH_MIN_MS + 1);
        });
        expect(getThreads).toHaveBeenCalledTimes(1);
        expect(container.textContent).toContain('took too long');
      } finally {
        vi.useRealTimers();
      }
    });

    it('"Check again" asks again, once', async () => {
      getThreads
        .mockResolvedValueOnce(pageTimedOut())
        .mockResolvedValueOnce(wire([thread(1, 'terminal', 'Second look')]));
      renderSection(filters());
      fireEvent.click(await screen.findByRole('button', { name: 'Check again' }));
      expect(await screen.findByText('Second look')).toBeTruthy();
      expect(getThreads).toHaveBeenCalledTimes(2);
    });

    it('a new search asks at once', async () => {
      getThreads
        .mockResolvedValueOnce(pageTimedOut())
        .mockResolvedValueOnce(wire([thread(1, 'terminal', 'Other words')]));
      const { rerender } = render(section(filters()));
      await screen.findByText(/took too long/);
      rerender(section(filters({ search: 'another search' })));
      expect(await screen.findByText('Other words')).toBeTruthy();
    });

    // Owner 2026-12-23: rows on screen, then a re-read (the list's rows moved) runs out of time —
    // the rows STAY, a line says they could not be refreshed, and nothing re-asks on its own.
    it('🔴 a re-read that times out keeps the rows, says so, and is not asked again on its own', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
      try {
        getThreads
          .mockResolvedValueOnce(wire([thread(1, 'terminal', 'Was shown')]))
          .mockResolvedValue(pageTimedOut());
        const state = filters();
        const { rerender, container } = render(section(state, vi.fn(), vi.fn(), 'r1'));
        await vi.waitFor(() => expect(container.textContent).toContain('Was shown'));
        await act(async () => {
          await vi.advanceTimersByTimeAsync(REFRESH_MIN_MS + 1);
        });
        rerender(section(state, vi.fn(), vi.fn(), 'r2'));
        await vi.waitFor(() =>
          expect(container.textContent).toContain('Could not refresh: this search took too long.')
        );
        expect(container.textContent).toContain('Was shown');
        expect(container.textContent).not.toContain('were not checked');
        expect(screen.getByRole('button', { name: 'Check again' })).toBeTruthy();
        expect(getThreads).toHaveBeenCalledTimes(2);
        expect(vi.getTimerCount()).toBe(0);
        await act(async () => {
          await vi.advanceTimersByTimeAsync(FAILED_RETRY_MS * 3);
        });
        rerender(section(state, vi.fn(), vi.fn(), 'r3'));
        await act(async () => {
          await vi.advanceTimersByTimeAsync(REFRESH_MIN_MS + 1);
        });
        expect(getThreads).toHaveBeenCalledTimes(2);
        expect(container.textContent).toContain('Was shown');
      } finally {
        vi.useRealTimers();
      }
    });

    it('"Check again" over kept rows asks page 1 again and shows its answer', async () => {
      getThreads
        .mockResolvedValueOnce(wire([thread(1, 'terminal', 'Was shown')]))
        .mockResolvedValueOnce(pageTimedOut())
        .mockResolvedValueOnce(wire([thread(2, 'terminal', 'Fresh row')]));
      const state = filters();
      const { rerender } = render(section(state, vi.fn(), vi.fn(), 'r1'));
      await screen.findByText('Was shown');
      afterRefreshWindow();
      rerender(section(state, vi.fn(), vi.fn(), 'r2'));
      fireEvent.click(await screen.findByRole('button', { name: 'Check again' }));
      expect(await screen.findByText('Fresh row')).toBeTruthy();
      expect(screen.queryByText(/Could not refresh/)).toBeNull();
      expect(getThreads.mock.calls[2]?.[1]).toBe(1);
    });

    it('🔴 "Check again" then a second timeout: the line again, no re-ask, no timer left', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
      try {
        getThreads.mockResolvedValue(pageTimedOut());
        const { container } = render(section(filters(), vi.fn(), vi.fn(), 'r1'));
        await vi.waitFor(() => expect(container.textContent).toContain('took too long'));
        fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
        await vi.waitFor(() => expect(getThreads).toHaveBeenCalledTimes(2));
        await vi.waitFor(() => expect(container.textContent).toContain('took too long'));
        expect(container.textContent).not.toContain('Trying again shortly');
        // No retry timer (FAILED_RETRY_MS) and no stale-ask timer is left behind.
        expect(vi.getTimerCount()).toBe(0);
        await act(async () => {
          await vi.advanceTimersByTimeAsync(FAILED_RETRY_MS * 3);
        });
        expect(getThreads).toHaveBeenCalledTimes(2);
      } finally {
        vi.useRealTimers();
      }
    });

    it('[control] an ERROR keeps its text and is asked again on its own after the window', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
      try {
        getThreads.mockRejectedValueOnce(new Error('503')).mockResolvedValueOnce(answer([]));
        const { container } = render(section(filters(), vi.fn(), vi.fn(), 'r1'));
        await vi.waitFor(() => expect(container.textContent).toContain('Trying again shortly'));
        await act(async () => {
          await vi.advanceTimersByTimeAsync(FAILED_RETRY_MS);
        });
        expect(getThreads).toHaveBeenCalledTimes(2);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('"Show more" and the time limit', () => {
    it('🔴 a page the limit cut empty says it took too long, and adds nothing', async () => {
      getThreads
        .mockResolvedValueOnce(wire([thread(1, 'terminal', 'First page')], {}, {}, 30))
        .mockResolvedValueOnce(wire([], { deadline: true }, {}, 30));
      renderSection(filters());
      fireEvent.click(await screen.findByRole('button', { name: /Show more/ }));
      expect(
        await screen.findByText('Could not load more: this search took too long. Try again.')
      ).toBeTruthy();
      expect(screen.getByText('First page')).toBeTruthy();
    });

    it('🔴 a page that timed out says it took too long, not a plain error', async () => {
      getThreads
        .mockResolvedValueOnce(wire([thread(1, 'terminal', 'First page')], {}, {}, 30))
        .mockResolvedValueOnce(pageTimedOut());
      renderSection(filters());
      fireEvent.click(await screen.findByRole('button', { name: /Show more/ }));
      expect(
        await screen.findByText(/Could not load more: this search took too long/)
      ).toBeTruthy();
      expect(screen.queryByText('Could not load more — try again.')).toBeNull();
    });

    it('[control] a page that FAILED keeps the error text', async () => {
      getThreads
        .mockResolvedValueOnce(wire([thread(1, 'terminal', 'First page')], {}, {}, 30))
        .mockRejectedValueOnce(new Error('503'));
      renderSection(filters());
      fireEvent.click(await screen.findByRole('button', { name: /Show more/ }));
      expect(await screen.findByText('Could not load more — try again.')).toBeTruthy();
    });
  });
});
