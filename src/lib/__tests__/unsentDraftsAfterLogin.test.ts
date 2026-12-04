/** Drafts after a login ends (owner, 2026-12-04): kept 24 hours, removed earlier for cause. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  KEPT_AFTER_LOGIN_MS,
  clearUnsentDraftsOfOthers,
  noteLoginEnded,
  pruneUnsentDraftsOnce,
  readUnsentDraft,
  resetUnsentDraftPruneForTests,
  unsentDraftKey,
  writeUnsentDraft,
} from '@/lib/unsentDrafts';
import { clearSessionClock } from '@/lib/sessionClock';
import { handleResponseError } from '@/lib/api-client';
import { useAuthStore } from '@/stores/authStore';
import type { User } from '@/types';

const HOUR = 60 * 60 * 1000;
const mine = unsentDraftKey(1, 7, 'thread:5') as string;
const otherWorkspace = unsentDraftKey(1, 8, 'thread:6') as string;
const theirs = unsentDraftKey(2, 7, 'thread:5') as string;
const kept = (key: string) => readUnsentDraft<string>(key) !== null;

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-04T17:00:00Z') });
  clearSessionClock();
  resetUnsentDraftPruneForTests();
  writeUnsentDraft(mine, 'my words');
  writeUnsentDraft(otherWorkspace, 'other words');
});
afterEach(() => vi.useRealTimers());

describe('a login that ran out', () => {
  it('keeps the drafts for 24 hours after it ended, then the app start removes them', () => {
    noteLoginEnded();
    vi.advanceTimersByTime(23 * HOUR);
    pruneUnsentDraftsOnce();
    expect(kept(mine)).toBe(true);

    vi.advanceTimersByTime(2 * HOUR);
    resetUnsentDraftPruneForTests(); // the next page load
    pruneUnsentDraftsOnce();
    expect(kept(mine)).toBe(false);
    expect(kept(otherWorkspace)).toBe(false);
  });

  it('learnt late (tab closed on Friday, opened Monday): counted from the last save, not now', () => {
    vi.advanceTimersByTime(3 * 24 * HOUR);
    noteLoginEnded();
    expect(kept(mine)).toBe(false);
  });

  it('the same person signs in within the 24 hours: the drafts are back, and stay', () => {
    noteLoginEnded();
    vi.advanceTimersByTime(20 * HOUR);
    clearUnsentDraftsOfOthers(1);
    vi.advanceTimersByTime(10 * HOUR);
    resetUnsentDraftPruneForTests();
    pruneUnsentDraftsOnce();
    expect(kept(mine)).toBe(true);
  });

  it('the same person signs in after the 24 hours (the login page was open): removed', () => {
    noteLoginEnded();
    vi.advanceTimersByTime(KEPT_AFTER_LOGIN_MS + HOUR);
    clearUnsentDraftsOfOthers(1);
    expect(kept(mine)).toBe(false);
  });

  it('someone else signs in: that person’s drafts are not shown, they are removed', () => {
    writeUnsentDraft(theirs, 'their words');
    noteLoginEnded();
    clearUnsentDraftsOfOthers(1);
    expect(kept(theirs)).toBe(false);
    expect(kept(mine)).toBe(true);
  });

  it('control: a live login keeps a draft for its week, whatever the hour', () => {
    vi.advanceTimersByTime(3 * 24 * HOUR);
    pruneUnsentDraftsOnce();
    expect(kept(mine)).toBe(true);
  });
});

describe('access removed or refused', () => {
  const refused = (status: number, code: string, workspace?: number) =>
    handleResponseError({
      response: { status, data: { success: false, code, error: 'x' } },
      config: {
        url: '/api/messages/threads',
        headers: workspace ? { 'X-Organization-Context': String(workspace) } : {},
      },
    }).catch(() => undefined);

  beforeEach(() => {
    useAuthStore.getState().login(null, { id: 1, email: 'a@example.com' } as User);
    useAuthStore.setState({ selectedOrganizationId: 7 });
    writeUnsentDraft(mine, 'my words');
    writeUnsentDraft(otherWorkspace, 'other words');
  });

  it('no longer a member of a workspace: its drafts go, the others stay', async () => {
    await refused(403, 'ORG_MEMBERSHIP_REQUIRED', 8);
    expect(kept(otherWorkspace)).toBe(false);
    expect(kept(mine)).toBe(true);
    await refused(403, 'ORG_MEMBERSHIP_REQUIRED');
    expect(kept(mine)).toBe(false);
  });

  it('control: a missing permission removes nothing', async () => {
    await refused(403, 'PERMISSION_DENIED', 7);
    expect(kept(mine)).toBe(true);
  });
});

it('the app start sweeps the drafts before the app draws anything', () => {
  // main.tsx runs once per page load and cannot be imported in a test (it renders the app).
  const main = readFileSync(resolve(__dirname, '../../main.tsx'), 'utf8');
  const sweep = main.indexOf('\npruneUnsentDraftsOnce();');
  expect(sweep).toBeGreaterThan(0);
  expect(sweep).toBeLessThan(main.indexOf('createRoot('));
});
