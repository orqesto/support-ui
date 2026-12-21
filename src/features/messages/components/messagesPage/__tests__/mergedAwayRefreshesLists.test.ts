/**
 * The open thread was merged away from its header: the picker has opened the thread it went into,
 * and the page drops this one from every cached list page, the board and the list it shows.
 * Through the page's real wiring (detailPanelProps). Invented data.
 */
import { describe, it, expect, vi } from 'vitest';
import type { QueryClient } from '@tanstack/react-query';
import type { Message } from '@/types';
import { detailPanelProps, type DetailPanelDeps } from '../detailPanelProps';

describe('onMergedAway', () => {
  it('clears the list cache, bumps the board, and re-reads the page it is on', () => {
    const clearCache = vi.fn();
    const bumpKanban = vi.fn();
    const fetchMessages = vi.fn(() => Promise.resolve());
    const handleRefreshMessage = vi.fn(() => Promise.resolve());
    const props = detailPanelProps(
      { id: 11 } as Message,
      {
        clearCache,
        bumpKanban,
        fetchMessages,
        handleRefreshMessage,
        messagesPagination: { page: 3 },
        queryClient: {} as QueryClient,
      } as unknown as DetailPanelDeps
    );
    props.onMergedAway?.();
    expect(clearCache).toHaveBeenCalledTimes(1);
    expect(bumpKanban).toHaveBeenCalledTimes(1);
    expect(fetchMessages).toHaveBeenCalledWith(3, true);
    // Never the old refresh: it re-read the thread that is deleted now.
    expect(handleRefreshMessage).not.toHaveBeenCalled();
  });
});
