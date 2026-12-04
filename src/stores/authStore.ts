import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { forceDisconnect } from '@/lib/socketManager';
import { similarResultsCache } from '@/lib/similarResultsCache';
import { clearLookupCache } from '@/lib/lookupResultCache';
import type { User } from '@/types';
import { logoutClearsProcessingPanels } from '@/stores/processingPanelStore';
import { forgetRememberedSearches } from '@/lib/searchMemory';
import {
  clearAllUnsentDrafts,
  clearUnsentDraftsOfOthers,
  noteLoginEnded,
} from '@/lib/unsentDrafts';
import { forgetAllOpenTabs } from '@/lib/openTabsStorage';
import { clearSessionCaches } from '@/lib/sessionCaches';
import { pinTabWorkspace, readTabWorkspace, writeTabWorkspace } from '@/lib/tabWorkspace';
import { watchCrossTabIdentity } from '@/lib/crossTabIdentity';
import { ownPhotoChanged } from '@/lib/ownPhotoSignal';

type AuthState = {
  user: User | null;
  token: string | null;
  isAuthenticated: boolean;
  selectedOrganizationId: number | null;
  login: (token: string | null, user: User) => void;
  /** `keepDrafts`: the session ran out, the person did not sign out: their text stays 24 hours. */
  logout: (options?: { keepDrafts?: boolean }) => void;
  setSelectedOrganization: (organizationId: number) => void;
  setUser: (user: User) => void;
};

/** Who signed in last in this tab, across a sign-out (logout sets the user to null). */
let lastSignedInId: number | null = null;

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      user: null,
      token: null,
      isAuthenticated: false,
      // Per TAB, not per browser — see `lib/tabWorkspace.ts`. Deliberately NOT in `partialize`:
      // `auth-storage` is shared by every tab, which is what made all tabs follow the last pick.
      selectedOrganizationId: readTabWorkspace(),

      login: (token: string | null, user: User) => {
        const previousId = get().user?.id ?? lastSignedInId;
        set({ token, user, isAuthenticated: true });
        // A different person: the cached lists show the previous person's view — drop them.
        if (previousId !== null && previousId !== user.id) ownPhotoChanged();
        // Unsent text kept through an expired session is only for the person who wrote it.
        clearUnsentDraftsOfOthers(user.id);
        lastSignedInId = user.id;
      },

      logout: (options) => {
        // The menu, a 401 and another tab's sign-out come through here; the socket's terminal
        // sign-out (socketManager endSessionAndRedirect) clears the same stored state itself and
        // reloads the page:
        // the next user must not inherit panels, closed runs or closed problems.
        logoutClearsProcessingPanels();
        // A searched address must not come back for the next person on this tab.
        forgetRememberedSearches();
        // Unsent editor text kept in this browser is the previous person's words.
        // Kept for 24 hours when the login ran out (lib/unsentDrafts).
        if (options?.keepDrafts === true) noteLoginEnded();
        else clearAllUnsentDrafts();
        // The open-tabs row names the previous person's threads and tickets.
        forgetAllOpenTabs();
        // What the thread and ticket panes last read (seededState, thumbnails).
        clearSessionCaches();
        forceDisconnect();
        similarResultsCache.clear();
        // A customer's connected-system records (the Lookups tab's 5-minute cache, #920).
        clearLookupCache();
        set({
          token: null,
          user: null,
          isAuthenticated: false,
          selectedOrganizationId: null,
        });
      },

      setSelectedOrganization: (organizationId: number) => {
        // Another workspace's threads and tickets must not be drawn from this one's last reads.
        if (get().selectedOrganizationId !== organizationId) clearSessionCaches();
        set({ selectedOrganizationId: organizationId });
      },

      setUser: (user: User) => {
        set({ user });
      },
    }),
    {
      name: 'auth-storage',
      partialize: (state) => ({
        // Persist only non-sensitive identity fields. Role and organizationRole are
        // intentionally excluded — storing them in localStorage allows client-side tampering
        // that can bypass FE route guards. The BE re-validates roles on every request.
        user: state.user
          ? {
              id: state.user.id,
              email: state.user.email,
              firstName: state.user.firstName,
              organizationId: state.user.organizationId,
            }
          : null,
        // isAuthenticated and token intentionally excluded — derived from user presence on hydration
      }),
      // A blob written before the selection moved per tab still holds `selectedOrganizationId`;
      // the default shallow merge would let it overwrite this tab's own value on every load.
      merge: (persisted, current) => {
        const stored = (persisted ?? {}) as Partial<AuthState>;
        const { selectedOrganizationId: _legacy, ...rest } = stored;
        return { ...current, ...rest };
      },
      onRehydrateStorage: () => (state) => {
        if (state) {
          state.isAuthenticated = state.user !== null;
        }
      },
    }
  )
);

pinTabWorkspace(useAuthStore.getState().selectedOrganizationId);

// Mirror every change — the setter, logout, and direct `setState` alike — into this tab's slot.
useAuthStore.subscribe((state, prev) => {
  if (state.selectedOrganizationId !== prev.selectedOrganizationId) {
    writeTabWorkspace(state.selectedOrganizationId);
  }
});

// Another tab signed out or in as someone else: reload, so this tab re-reads the login and every
// list fresh instead of showing (and acting as) the previous person (crossTabIdentity.ts).
if (typeof window !== 'undefined') {
  watchCrossTabIdentity(
    () => useAuthStore.getState().user?.id ?? null,
    () => window.location.reload()
  );
}
