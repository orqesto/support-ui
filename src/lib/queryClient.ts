import { focusManager, QueryClient } from '@tanstack/react-query';
import { onUserIdleChange } from '@/lib/userIdle';
import { useAuthStore } from '@/stores/authStore';

/**
 * The app's one react-query client, created here (not in main.tsx) so the identity watch below
 * can reach it.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
      // A read under 30 s old is reused when a screen mounts again instead of re-sent. Keys that
      // change less often set longer times themselves; every mutation invalidates its keys, and
      // refetchInterval polls are not affected (FE modularity F7, 2026-11-06).
      staleTime: 30_000,
    },
  },
});

type IdentitySnapshot = {
  user?: { id: number } | null;
  selectedOrganizationId?: number | null;
};

/**
 * Evict every cached query when the identity behind it changes: a sign-out, a sign-in as
 * someone else, or an in-place workspace switch (the console's WorkspaceShell, a shared link
 * landing in another workspace). The two client-side logout paths — the sidebar's `logout()` +
 * `navigate('/login')`, and App.tsx's 401/403 profile-restore branch — never reload the page,
 * so the cache outlived the person it belonged to: the next user in the same tab could see the
 * previous workspace's SLA breach list (customers' addresses and subjects), source names and
 * model lists until a refetch landed, up to the 5–30 minute staleTimes some keys carry (FE audit
 * 2026-09-29, E-H3). The Zustand list caches key on identity (`identityScope.ts`); react-query
 * keys are spread over dozens of files, so the one subscription here evicts instead.
 *
 * Defensive shape, as `identityScope.ts`: test files mock `@/stores/authStore` as a bare
 * selector with no `subscribe`, and loading this module must never throw there.
 */
export const evictQueriesOnIdentityChange = (client: QueryClient = queryClient): (() => void) => {
  const store = useAuthStore as unknown as {
    subscribe?: (
      fn: (state: IdentitySnapshot, prev: IdentitySnapshot) => void
    ) => (() => void) | void;
  };
  if (typeof store.subscribe !== 'function') return () => undefined;
  const unsubscribe = store.subscribe((state, prev) => {
    const userChanged = (state.user?.id ?? null) !== (prev.user?.id ?? null);
    const orgChanged =
      (state.selectedOrganizationId ?? null) !== (prev.selectedOrganizationId ?? null);
    if (userChanged || orgChanged) client.clear();
  });
  return typeof unsubscribe === 'function' ? unsubscribe : () => undefined;
};

/**
 * While the tab is idle react-query counts as "not focused": its `refetchInterval` polls and its
 * retries stop. On return each polled query that is out of date is read once.
 */
export const pauseQueriesWhileIdle = (client: QueryClient = queryClient): (() => void) =>
  onUserIdleChange((idle) => {
    if (idle) {
      focusManager.setFocused(false);
      return;
    }
    // `undefined`: back to react-query's own rule (is the page visible).
    focusManager.setFocused(undefined);
    void client.refetchQueries(
      {
        type: 'active',
        predicate: (query) =>
          query.isStale() && query.observers.some((observer) => observer.options.refetchInterval),
      },
      { cancelRefetch: false }
    );
  });
