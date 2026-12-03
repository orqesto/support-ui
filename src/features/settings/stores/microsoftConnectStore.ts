import { create } from 'zustand';
import {
  microsoftOAuthService,
  type MicrosoftConnectRequest,
  type MicrosoftConnectResult,
  type MicrosoftResume,
} from '@/features/settings/services/microsoft-oauth.service';
import { KB_MINING_DEFERRED_LINE } from '@/features/settings/components/integrations/kbRangeCopy';
import { logger } from '@/lib/logger';
import { integrationsService, type Integration } from '@/services/integrations.service';
import { useAuthStore } from '@/stores/authStore';
import type { AlertState } from '@/types/alert';

/**
 * The Microsoft 365 sign-in in progress, outside the card: closing the card, its row or the page
 * while waiting must lose neither the result nor the new mailbox's teams. One sign-in at a time.
 */
export type MicrosoftPhase = 'idle' | 'signing_in' | 'leaving' | 'finishing';

/** What the card has to show, once, when it is (again) on screen. */
export type MicrosoftOutcome = {
  alert: AlertState;
  /** The server may have changed something: read the list again. */
  reread: boolean;
  closeForm: boolean;
};

type Teams = Pick<MicrosoftResume, 'departmentIds' | 'defaultDepartmentId'>;

type State = {
  /** The workspace all of this belongs to; another one never sees it. */
  organizationId: number | null;
  phase: MicrosoftPhase;
  outcome: MicrosoftOutcome | null;
  /** The request whose pop-up was blocked. */
  blocked: MicrosoftConnectRequest | null;
  reviewId: number | null;
  /** Only the review opened by a new connect may start the sync by itself. */
  autoStartId: number | null;
  /** A just-connected mailbox, which the list leaves out while another team is selected. */
  connectedRow: Integration | null;
  signIn: (request: MicrosoftConnectRequest, teams: Teams) => Promise<void>;
  signInFullPage: (request: MicrosoftConnectRequest, teams: Teams) => Promise<void>;
  finishFullPage: () => Promise<void>;
  cancel: () => void;
  showReview: (id: number | null) => void;
  /** It was tried, the person changed something, or the panel was left: it never comes back. */
  endAutoStart: (id: number) => void;
  rereadConnectedRow: () => Promise<void>;
  takeOutcome: () => MicrosoftOutcome | null;
  reset: () => void;
};

export const currentOrganizationId = (): number | null => {
  const { selectedOrganizationId, user } = useAuthStore.getState();
  return selectedOrganizationId ?? user?.organizationId ?? null;
};

const EMPTY = {
  organizationId: null,
  phase: 'idle' as const,
  outcome: null,
  blocked: null,
  reviewId: null,
  autoStartId: null,
  connectedRow: null,
};

/** Every mailbox of the workspace, whatever team the header has selected; null when unreadable. */
const everyMailbox = async (): Promise<Integration[] | null> => {
  try {
    return (await integrationsService.getAll({ everyTeam: true })).data ?? null;
  } catch {
    logger.warn('The mailboxes of the workspace could not be read');
    return null;
  }
};
const knownIds = async (): Promise<number[] | null> =>
  (await everyMailbox())?.map(({ id }) => id) ?? null;

let running: AbortController | null = null;
/** The workspace the running flow began in, as far as the app knew. */
let startedIn: number | null = null;

export const useMicrosoftConnectStore = create<State>((set, get) => {
  /** Begins a flow: refused while one runs; what another workspace left here is dropped. */
  const begin = (phase: MicrosoftPhase): AbortController | null => {
    if (running) return null;
    running = new AbortController();
    const organizationId = currentOrganizationId();
    startedIn = organizationId;
    set({
      ...(get().organizationId === organizationId ? {} : EMPTY),
      organizationId,
      phase,
      blocked: null,
      outcome: null,
    });
    return running;
  };
  const end = (own: AbortController) => {
    if (running !== own) return;
    running = null;
    set({ phase: 'idle' });
  };

  const onConnected = async (
    result: Extract<MicrosoftConnectResult, { ok: true }>,
    request: MicrosoftConnectRequest,
    resume: MicrosoftResume
  ) => {
    const { id, name, email } = result.data;
    const shownName = [email, name].find(Boolean) ?? 'The mailbox';
    // An older server does not say whether the mailbox was here: then by the list read before. Not
    // knowing that either, it is not called new: its teams are left as they are.
    const here = result.reconnected ?? resume.preConnectIds?.includes(id);
    const unsure = request.sourceId === undefined && here === undefined;
    const isNew = request.sourceId === undefined && here === false;
    let teamsSaved = true;
    if (isNew && resume.departmentIds.length > 0) {
      // The app chose another workspace meanwhile: the teams belong to the one it began in.
      const sameWorkspace = startedIn === null || startedIn === currentOrganizationId();
      teamsSaved =
        sameWorkspace &&
        (await integrationsService
        .setSourceDepartments(id, resume.departmentIds, resume.defaultDepartmentId)
        .then(
          () => true,
          () => false
        ));
    }
    const row = isNew ? (await everyMailbox())?.find((each) => each.id === id) : undefined;
    const lines = [
      isNew
        ? `${shownName} was added. It is paused while its messages are counted.`
        : unsure
          ? `${shownName} is connected. Check its teams in the list.`
          : `${shownName} is signed in again. Its settings and teams were kept.`,
      ...(teamsSaved ? [] : ['Its teams could not be saved. Set them in the list of mailboxes.']),
      ...(result.kbMiningDeferred ? [KB_MINING_DEFERRED_LINE] : []),
    ];
    set({
      ...(isNew ? { reviewId: id, autoStartId: id, connectedRow: row ?? null } : {}),
      outcome: {
        reread: true,
        closeForm: true,
        alert: {
          open: true,
          title: isNew || unsure ? 'Mailbox connected' : 'Signed in again',
          description: lines.join('\n\n'),
          variant: lines.length > 1 || unsure ? 'warning' : 'success',
        },
      },
    });
  };

  const onResult = async (
    result: MicrosoftConnectResult,
    request: MicrosoftConnectRequest,
    resume: MicrosoftResume
  ) => {
    // The workspace was switched meanwhile: no request and no message of this one may land there.
    if (get().organizationId !== currentOrganizationId()) return;
    if (result.ok) return onConnected(result, request, resume);
    if (result.kind === 'cancelled') return;
    if (result.kind === 'popup_blocked') {
      set({ blocked: request });
      return;
    }
    set({
      outcome: {
        reread: result.kind === 'no_answer' || result.kind === 'unclear',
        closeForm: false,
        alert: {
          open: true,
          title: request.sourceId === undefined ? 'Mailbox not connected' : 'Not signed in',
          description: result.text,
          variant: 'error',
        },
      },
    });
  };

  return {
    ...EMPTY,
    signIn: async (request, teams) => {
      const own = begin('signing_in');
      if (!own) return;
      try {
        // Called first: the window must open in the click itself, before any wait.
        const answer = microsoftOAuthService.connectWithPopup(request, {
          signal: own.signal,
          onFinishing: () => set({ phase: 'finishing' }),
        });
        const known = request.sourceId === undefined ? knownIds() : Promise.resolve(null);
        const result = await answer;
        await onResult(result, request, { ...teams, preConnectIds: await known });
      } finally {
        end(own);
      }
    },
    signInFullPage: async (request, teams) => {
      const own = begin('leaving');
      if (!own) return;
      try {
        const preConnectIds = request.sourceId === undefined ? await knownIds() : null;
        const resume = { ...teams, preConnectIds };
        const result = await microsoftOAuthService.redirectToOAuth(request, resume);
        if (!result.ok) await onResult(result, request, resume);
      } finally {
        end(own);
      }
    },
    finishFullPage: async () => {
      if (!microsoftOAuthService.hasPendingRedirectResult()) return;
      const own = begin('finishing');
      if (!own) return;
      try {
        const back = await microsoftOAuthService.consumePendingRedirectResult();
        if (back) await onResult(back.result, back.request, back.resume);
      } finally {
        end(own);
      }
    },
    cancel: () => running?.abort(),
    showReview: (id) => set({ reviewId: id, autoStartId: null }),
    endAutoStart: (id) => {
      if (get().autoStartId === id) set({ autoStartId: null });
    },
    rereadConnectedRow: async () => {
      const held = get().connectedRow;
      if (!held) return;
      const rows = await everyMailbox();
      if (rows && get().connectedRow?.id === held.id) {
        set({ connectedRow: rows.find((row) => row.id === held.id) ?? null });
      }
    },
    takeOutcome: () => {
      const { outcome, organizationId } = get();
      if (!outcome || organizationId !== currentOrganizationId()) return null;
      set({ outcome: null });
      return outcome;
    },
    reset: () => {
      running = null;
      set(EMPTY);
    },
  };
});

/**
 * With no workspace selected, the app selects the first one by itself when its list arrives. That
 * is not a switch: what is under way or waits to be shown goes along. Opening a workspace in the
 * console is a person's choice, and so is every later change.
 */
const followFirstSelection = (
  state: ReturnType<typeof useAuthStore.getState>,
  prev: ReturnType<typeof useAuthStore.getState>
): void => {
  if (prev.selectedOrganizationId !== null || state.selectedOrganizationId === null) return;
  if (!state.user || state.user.id !== prev.user?.id) return;
  if (window.location.pathname.startsWith('/console/')) return;
  const before = prev.user.organizationId ?? null;
  const { organizationId } = useMicrosoftConnectStore.getState();
  if (organizationId === before)
    useMicrosoftConnectStore.setState({ organizationId: state.selectedOrganizationId });
};
// Tests may replace the auth store by a plain function.
(useAuthStore as Partial<typeof useAuthStore>).subscribe?.(followFirstSelection);

/** Something of this workspace is under way or waits to be shown: the card must stay mounted. */
export const useMicrosoftConnectBusy = (): boolean => {
  const organizationId = useAuthStore(
    (state) => state.selectedOrganizationId ?? state.user?.organizationId ?? null
  );
  return useMicrosoftConnectStore(
    (state) =>
      state.organizationId === organizationId &&
      (state.phase !== 'idle' || state.outcome !== null || state.blocked !== null)
  );
};

/** The mailbox just connected, when the list of the selected team leaves it out. */
export const useMicrosoftConnectedRow = (
  integrations: readonly { id: number }[]
): Integration | null => {
  const organizationId = useAuthStore(
    (state) => state.selectedOrganizationId ?? state.user?.organizationId ?? null
  );
  const row = useMicrosoftConnectStore((state) =>
    state.organizationId === organizationId ? state.connectedRow : null
  );
  return row && integrations.some(({ id }) => id === row.id) ? null : row;
};
