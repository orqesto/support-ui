/**
 * 2026-09-17: a Confluence source with a partial token showed a GREEN dot — the dot meant
 * "enabled", not "working" — and a sync with nothing selected read "Synced 0 pages" in green.
 */
import { describe, expect, it } from 'vitest';
import { syncDot, syncMeta } from '../confluenceCardHelpers';

describe('syncDot — health, not enabled', () => {
  it('THE BUG: an enabled source whose sync failed is red, not green', () => {
    expect(syncDot({ enabled: true, lastSyncStatus: 'failed' })).toEqual({ cls: 'bg-destructive', label: 'Sync failed' });
  });

  it('green only after a successful sync', () => {
    expect(syncDot({ enabled: true, lastSyncStatus: 'success' }).cls).toBe('bg-success');
    expect(syncDot({ enabled: true, lastSyncStatus: null }).cls).toBe('bg-warning');
    expect(syncDot({ enabled: true, lastSyncStatus: 'syncing' }).cls).toBe('bg-muted-foreground');
  });

  it('a paused source is grey whatever its last sync said', () => {
    expect(syncDot({ enabled: false, lastSyncStatus: 'failed' }).cls).toBe('bg-faint-foreground');
  });
});

describe('syncMeta — nothing selected', () => {
  const synced = { lastSyncStatus: 'success' as const, lastSyncedAt: null, lastSyncedPageCount: 0, lastSyncError: null };

  it('a successful sync with nothing selected says so, instead of "Synced 0 pages" in green', () => {
    expect(syncMeta(synced, 0).text).toMatch(/nothing selected yet/i);
    expect(syncMeta(synced, 0).cls).toBe('text-warning');
  });

  it('CONTROL: with a selection, zero pages is still reported as a sync', () => {
    expect(syncMeta(synced, 2).text).toBe('Synced 0 pages');
  });

  it('pages processed one by one (no config selection) still read as synced', () => {
    expect(syncMeta({ ...synced, lastSyncedPageCount: 3 }, 0).text).toBe('Synced 3 pages');
  });
});

describe('a successful sync that could not find a selected folder', () => {
  const partial = {
    enabled: true,
    lastSyncStatus: 'success' as const,
    lastSyncedAt: null,
    lastSyncedPageCount: 3,
    lastSyncError: '1 selected folder was not found in Confluence',
  };

  it('says what is missing, as a warning, next to what was synced', () => {
    expect(syncMeta(partial, 1)).toEqual({
      text: 'Synced 3 pages. 1 selected folder was not found in Confluence',
      cls: 'text-warning',
    });
  });

  it('no page left and none selected by folder: still says why, not "nothing selected yet"', () => {
    expect(syncMeta({ ...partial, lastSyncedPageCount: 0 }, 0).text).toBe(
      'Synced 0 pages. 1 selected folder was not found in Confluence'
    );
  });

  it('the dot is not green', () => {
    expect(syncDot(partial)).toEqual({ cls: 'bg-warning', label: 'Synced, with a warning' });
  });

  it('CONTROL: without a message the same sync is green', () => {
    expect(syncMeta({ ...partial, lastSyncError: null }, 1).cls).toBe('text-success');
    expect(syncDot({ ...partial, lastSyncError: null }).cls).toBe('bg-success');
  });
});
