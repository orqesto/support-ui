import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useHipaaModeStore } from '@/stores/hipaaModeStore';

const get = vi.hoisted(() => vi.fn((..._args: unknown[]) => new Promise<unknown>(() => {})));
const toastError = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api-client', () => ({ apiClient: { get, post: vi.fn() } }));
vi.mock('@/lib/toast', () => ({ toast: { error: toastError, success: vi.fn() } }));
vi.mock('@/lib/socketManager', () => ({
  getSocket: vi.fn(),
  releaseSocket: vi.fn(),
  subscribeToEvent: vi.fn(),
  unsubscribeFromEvent: vi.fn(),
}));
vi.mock('@/features/tickets/services/comments.service', () => ({
  commentsService: {
    getAll: () => Promise.resolve({ success: true, data: [] }),
    getTicketAttachments: () =>
      Promise.resolve({
        success: true,
        data: [
          {
            id: 4,
            originalFilename: 'a.pdf',
            mimeType: 'application/pdf',
            size: 9,
            createdAt: '2026-01-01T00:00:00Z',
            url: 'https://jira.example/a.pdf',
            externalId: '77',
          },
        ],
      }),
  },
}));
const { TicketComments } = await import('../TicketComments');
const { TicketAttachments } = await import('../TicketAttachments');
afterEach(() => useHipaaModeStore.setState({ hipaaMode: false, settled: false }));

describe.each([true, false])('Jira data on a ticket, HIPAA mode %s', (on) => {
  beforeEach(() => {
    get.mockClear();
    toastError.mockClear();
    useHipaaModeStore.setState({ hipaaMode: on, settled: true });
  });
  it('comments: sync is offered only when the mode is off', async () => {
    render(<TicketComments ticketId={5} hasJiraLink />);
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /Sync from Jira/ }) === null).toBe(on)
    );
    expect(screen.queryAllByText(/Off in HIPAA mode/).length > 0).toBe(on);
  });
  it('a file kept in Jira is not asked for', async () => {
    render(<TicketAttachments ticketId={5} />);
    fireEvent.click(await screen.findByRole('button', { name: /Download/ }));
    if (on) await waitFor(() => expect(toastError).toHaveBeenCalledWith('Off in HIPAA mode'));
    expect(get.mock.calls.some(([url]) => String(url).includes('/jira/'))).toBe(!on);
  });
});
