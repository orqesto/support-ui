/**
 * The bulk Reanalyse run this tab follows belongs to ONE workspace and ONE person (release audit
 * 2026-12-21, MED-1). Kept in sessionStorage, it survived a workspace switch (the switcher reloads
 * the page, and sessionStorage outlives a reload) and a sign-out in the same tab: the panel then
 * asked about workspace A's ids in workspace B, the server counted every one as gone, and the run
 * was reported as "merged or deleted". And one click is one run (LOW-2): a check that sees nothing
 * pending between two batches of the same click must not make the next batch a new run.
 * Invented data.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { User } from '@/types';
import { useAuthStore } from '@/stores/authStore';
import { REANALYSE_STORAGE_KEY, useReanalyseRunStore } from '../reanalyseRunStore';

const signedIn = (org: number, user: number) =>
  useAuthStore.setState({
    selectedOrganizationId: org,
    user: { id: user, email: `agent${user}@example.com` } as User,
    isAuthenticated: true,
  });
const stored = () => sessionStorage.getItem(REANALYSE_STORAGE_KEY);
const record = (org: number | null, user: number | null) =>
  JSON.stringify({ ids: [1, 2, 3], startedAt: Date.now() - 1000, samples: [], org, user });

let clicks = 0;
const click = () => `scope-test-click-${(clicks += 1)}`;

beforeEach(() => {
  signedIn(1, 10);
  useReanalyseRunStore.setState({ run: null, finished: false });
  sessionStorage.clear();
});

describe('a run is read back only in its own workspace, by its own person', () => {
  it('reads back a run of this workspace and person', () => {
    sessionStorage.setItem(REANALYSE_STORAGE_KEY, record(1, 10));
    useReanalyseRunStore.getState().reloadForTests();
    expect(useReanalyseRunStore.getState().run?.ids).toEqual([1, 2, 3]);
  });

  it('drops a stored run of another workspace', () => {
    sessionStorage.setItem(REANALYSE_STORAGE_KEY, record(2, 10));
    useReanalyseRunStore.getState().reloadForTests();
    expect(useReanalyseRunStore.getState().run).toBeNull();
    expect(stored()).toBeNull();
  });

  it('drops a stored run of another person', () => {
    sessionStorage.setItem(REANALYSE_STORAGE_KEY, record(1, 11));
    useReanalyseRunStore.getState().reloadForTests();
    expect(useReanalyseRunStore.getState().run).toBeNull();
    expect(stored()).toBeNull();
  });

  it('drops a stored run that does not say whose it is (the earlier shape)', () => {
    sessionStorage.setItem(
      REANALYSE_STORAGE_KEY,
      JSON.stringify({ ids: [1, 2, 3], startedAt: Date.now() - 1000, samples: [] })
    );
    useReanalyseRunStore.getState().reloadForTests();
    expect(useReanalyseRunStore.getState().run).toBeNull();
  });
});

describe('a switch of workspace or person ends the run in this tab', () => {
  it('a workspace switch clears the run and its stored record', () => {
    useReanalyseRunStore.getState().track([1, 2, 3], click());
    expect(stored()).not.toBeNull();
    signedIn(2, 10);
    expect(useReanalyseRunStore.getState().run).toBeNull();
    expect(stored()).toBeNull();
  });

  it('a sign-out clears the run (the menu logs out without a reload)', () => {
    useReanalyseRunStore.getState().track([1, 2, 3], click());
    useAuthStore.getState().logout();
    expect(useReanalyseRunStore.getState().run).toBeNull();
    expect(stored()).toBeNull();
  });

  it('another person signing in in this tab does not see the run', () => {
    useReanalyseRunStore.getState().track([1, 2, 3], click());
    signedIn(1, 11);
    expect(useReanalyseRunStore.getState().run).toBeNull();
    expect(stored()).toBeNull();
  });
});

describe('one click is one run', () => {
  it('a later batch of the same click joins the run a check had seen finished', () => {
    const key = click();
    useReanalyseRunStore.getState().track([1, 2, 3], key);
    const { startedAt } = useReanalyseRunStore.getState().run!;
    useReanalyseRunStore.getState().finish();
    useReanalyseRunStore.getState().track([4, 5], key);
    const { run, finished } = useReanalyseRunStore.getState();
    expect(run?.ids).toEqual([1, 2, 3, 4, 5]);
    expect(run?.startedAt).toBe(startedAt);
    expect(finished).toBe(false);
    expect((JSON.parse(stored() ?? 'null') as { ids?: number[] } | null)?.ids).toEqual([
      1, 2, 3, 4, 5,
    ]);
  });

  it('a NEW click after a finished run starts a new run', () => {
    useReanalyseRunStore.getState().track([1, 2, 3], click());
    useReanalyseRunStore.getState().finish();
    useReanalyseRunStore.getState().track([6], click());
    expect(useReanalyseRunStore.getState().run?.ids).toEqual([6]);
  });
});
