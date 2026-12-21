/**
 * A bulk merge from the list can take away the thread open in the panel. The merge deletes it, so
 * the panel left on it read it again on every live update, each read a 404 "Thread not found"
 * (2026-12-19). The URL now names the thread they went into (its read replaces the panel), and
 * only then; the rest of the URL stays.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import type { MergeRow } from '../../MergeConfirmDialog';
import { getConvUrlId } from '@/lib/messageHelpers';

const captured = vi.hoisted(() => ({
  onMerged: null as null | ((survivor: MergeRow) => void),
  search: '',
}));
vi.mock('../../bulk/BulkMergeDialog', () => ({
  BulkMergeDialog: (props: { onMerged: (survivor: MergeRow) => void }) => {
    captured.onMerged = props.onMerged;
    return null;
  },
}));
vi.mock('../../bulk/BulkConfirmDialog', () => ({ BulkConfirmDialog: () => null }));
vi.mock('../../../presence/bulkWriting', () => ({ useBulkWritingNote: () => null }));
vi.mock('../../../hooks/useUnsentBatchNotice', () => ({ useUnsentBatchNotice: () => {} }));
vi.mock('@/hooks/useCurrentOrgCode', () => ({ useCurrentOrgCode: () => 'ABC' }));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() } }));

const { BulkDialogs } = await import('../BulkDialogs');

const survivor = { id: 12, publicId: 'SUP-12' } as MergeRow;
const START = '/threads?id=ABC-SUP-11&lifecycle=all&queue=suspicious&read=unread&mode=board';

const Where = () => {
  captured.search = useLocation().search;
  return null;
};

const mergeWith = (selectedIds: number[], openMessageId: number | undefined) => {
  const fetchMessages = vi.fn(() => Promise.resolve());
  render(
    <MemoryRouter initialEntries={[START]}>
      <BulkDialogs
        bulkAction={null}
        setBulkAction={vi.fn()}
        bulkSelection={{ selectedIds, clear: vi.fn(), previews: {} } as never}
        bulkRunning={false}
        runBulkAction={vi.fn(() => Promise.resolve())}
        bulkMergeOpen
        setBulkMergeOpen={vi.fn()}
        bumpKanban={vi.fn()}
        fetchMessages={fetchMessages as never}
        messagesPagination={{ page: 1, limit: 50, total: 3, totalPages: 1 } as never}
        openMessageId={openMessageId}
      />
      <Where />
    </MemoryRouter>
  );
  act(() => captured.onMerged!(survivor));
  return { params: new URLSearchParams(captured.search), fetchMessages };
};

beforeEach(() => {
  captured.onMerged = null;
  captured.search = '';
});

describe('bulk merge and the open panel', () => {
  it('the open thread was merged away: the URL names the thread they went into', () => {
    const { params, fetchMessages } = mergeWith([11, 12, 13], 11);
    expect(params.get('id')).toBe(getConvUrlId(survivor, 'ABC'));
    expect(params.get('id')).not.toBe('ABC-SUP-11');
    // Every filter of the list's URL stays (a bare `?id=` reset queue and read to All).
    expect(params.get('lifecycle')).toBe('all');
    expect(params.get('queue')).toBe('suspicious');
    expect(params.get('read')).toBe('unread');
    expect(params.get('mode')).toBe('board');
    expect([...params.keys()]).toHaveLength(5);
    expect(fetchMessages).toHaveBeenCalledTimes(1);
  });

  it('control: the open thread is the one they went into, so the URL stays', () => {
    expect(mergeWith([11, 12, 13], 12).params.get('id')).toBe('ABC-SUP-11');
  });

  it('control: the open thread was not in the merge', () => {
    expect(mergeWith([11, 12], 13).params.get('id')).toBe('ABC-SUP-11');
  });

  it('control: no thread open', () => {
    expect(mergeWith([11, 12], undefined).params.get('id')).toBe('ABC-SUP-11');
  });
});
