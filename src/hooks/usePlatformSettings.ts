import { useEffect, useRef } from 'react';
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from '@/lib/toast';
import { gateKey } from '@/services/commentConditionGate';
import {
  platformSettingsService,
  type DefaultStorageInput,
  type ManagedAiInput,
  type PlatformDatabaseInput,
  type PlatformCustomApiInput,
  type PlatformAnalysisHourlyInput,
  type PlatformDraftsInput,
  type PlatformIngestionInput,
  type PlatformKbInput,
  type PlatformSecretKey,
  type ReasoningInput,
} from '@/services/platformSettings.service';
import type { PlatformRoutingInput } from '@/services/routingSettings';
import type { PlatformSearchDeadlineInput } from '@/services/searchDeadlineSettings';

const KEY = ['platform', 'settings'] as const;
const FREE_STARTER_KEY = ['platform', 'settings', 'free-starter'] as const;

/** Free's KB starter allowance (its own route); null on a backend without it. */
export const usePlatformFreeStarter = () =>
  useQuery({
    queryKey: FREE_STARTER_KEY,
    queryFn: () => platformSettingsService.getFreeStarter(),
    staleTime: 30 * 1000,
    refetchOnWindowFocus: false,
  });

export const useUpdatePlatformFreeStarter = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (kbAllowanceMicros: number) =>
      platformSettingsService.updateFreeStarter(kbAllowanceMicros),
    onSuccess: () => qc.invalidateQueries({ queryKey: FREE_STARTER_KEY }),
    onError: (error: unknown) => toast.failure('save the free AI allowance', error),
  });
};
const MODELS_KEY = ['platform', 'settings', 'ai-models'] as const;

export const usePlatformSettings = () =>
  useQuery({
    queryKey: KEY,
    queryFn: () => platformSettingsService.get(),
    staleTime: 30 * 1000,
    refetchOnWindowFocus: false,
  });

/**
 * The per-provider model catalog for the tier pickers. Static server-side, so it
 * is cached hard — switching provider re-reads from cache, never re-fetches.
 */
export const usePlatformAiModels = () =>
  useQuery({
    queryKey: MODELS_KEY,
    queryFn: () => platformSettingsService.models(),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });

/** Live Bedrock models for the platform's credentials, while the console is choosing a model. */
export const usePlatformBedrockModels = (region: string | undefined) =>
  useQuery({
    queryKey: ['platform', 'settings', 'bedrock-models', region ?? ''],
    queryFn: () => platformSettingsService.bedrockModels(region ?? ''),
    enabled: !!region,
    // 30 min — match the BE cache — for a list only; a "no list" answer is asked again next time.
    staleTime: (query) => (query.state.data?.payload ? 30 * 60 * 1000 : 0),
    retry: 0,
  });

/**
 * Mutations all invalidate the settings query so the source badges + statuses refresh.
 *
 * ⛔ A SAVE MUST REPORT ITS OWN REFUSAL. Until 2026-09-11 none of these carried `onError`,
 * their cards passed `{ onSuccess }` only, and `main.tsx` installs no MutationCache handler —
 * so a rejected save was swallowed whole. Verified on staging: an invalid Bedrock role ARN
 * flipped the button to "Loading…" and back and rendered nothing anywhere on the page.
 *
 * Two mutations here deliberately stay silent, because their CALLER already shows the
 * failure where it belongs: `setSecret` (SecretField renders the refusal beside the input,
 * so the value can be retyped) and `testStorage` (the card renders a probe result). A toast
 * on top of either would report one refusal twice — the tests pin both.
 */
export const useUpdatePlatformAi = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: ManagedAiInput) => platformSettingsService.updateAi(input),
    // The model-gate cards show the platform model this save may change.
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: KEY }),
        qc.invalidateQueries({ queryKey: gateKey('comment_condition') }),
        qc.invalidateQueries({ queryKey: gateKey('note_split') }),
        qc.invalidateQueries({ queryKey: gateKey('cc_recheck') }),
        qc.invalidateQueries({ queryKey: gateKey('team_category_pick') }),
      ]),
    onError: (error: unknown) => toast.failure('save the Managed AI defaults', error),
  });
};

export const useUpdatePlatformStorage = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: DefaultStorageInput) => platformSettingsService.updateStorage(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
    onError: (error: unknown) => toast.failure('save the storage defaults', error),
  });
};

export const useUpdatePlatformKb = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: PlatformKbInput) => platformSettingsService.updateKb(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
    onError: (error: unknown) => toast.failure('save the knowledge-base setting', error),
  });
};

export const useUpdatePlatformCustomApi = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: PlatformCustomApiInput) =>
      platformSettingsService.updateCustomApiHealth(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
    onError: (error: unknown) => toast.failure('save the custom API health setting', error),
  });
};

export const useUpdateConfluenceRemovalHold = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (sharePercent: number) =>
      platformSettingsService.updateConfluenceRemovalHold(sharePercent),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
    onError: (error: unknown) => toast.failure('save the Confluence removal setting', error),
  });
};

export const useUpdatePlatformAnalysisHourly = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: PlatformAnalysisHourlyInput) =>
      platformSettingsService.updateAnalysisHourly(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
    onError: (error: unknown) => toast.failure('save the hourly AI call limit', error),
  });
};

/** Fetch the platform settings again now; rejects when the fetch failed. */
export const useRefetchPlatformSettings = () => {
  const qc = useQueryClient();
  // exact: only the settings query itself, not every ['platform','settings',…] query under it.
  return () => qc.refetchQueries({ queryKey: KEY, exact: true }, { throwOnError: true });
};

export const useUpdatePlatformDrafts = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: PlatformDraftsInput) => platformSettingsService.updateDrafts(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
    onError: (error: unknown) => toast.failure('save the AI draft settings', error),
  });
};

export const useUpdatePlatformIngestion = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: PlatformIngestionInput) => platformSettingsService.updateIngestion(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
    onError: (error: unknown) => toast.failure('save the import limits', error),
  });
};

export const useUpdatePlatformRouting = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: PlatformRoutingInput) => platformSettingsService.updateRouting(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
    onError: (error: unknown) => toast.failure('save the routing settings', error),
  });
};

export const useUpdatePlatformDatabase = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: PlatformDatabaseInput) => platformSettingsService.updateDatabase(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  });
};

/**
 * The refetch runs INSIDE the mutation, so the save stays pending (and the card stays locked)
 * until the stored value it changed has been read back. `exact: true`: only the settings
 * query, not the ai-models catalog that shares its key prefix.
 *
 * Errors: while the card is mounted it renders the refusal itself, naming the rejected field,
 * so no toast (it would report one refusal twice). A save that fails AFTER the card unmounted
 * has nobody left to show it — that one toasts, like the sibling saves.
 */
const REASONING_SAVE_KEY = ['platform', 'settings', 'reasoning'] as const;

/**
 * True while ANY reasoning save or reset is in flight — not just one started by the calling
 * component. TanStack v5 keeps `isPending` per useMutation instance, so a card remounted mid-save
 * (navigate away and back) read it as false and rendered unlocked over the old cached value.
 */
export const useIsSavingPlatformReasoning = (): boolean =>
  useIsMutating({ mutationKey: REASONING_SAVE_KEY }) > 0;

export const useUpdatePlatformReasoning = () => {
  const qc = useQueryClient();
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return useMutation({
    mutationKey: REASONING_SAVE_KEY,
    // Nothing reads the PATCH answer: the refetch below is what the card renders from.
    mutationFn: async (input: ReasoningInput): Promise<void> => {
      await platformSettingsService.updateReasoning(input);
      await qc.invalidateQueries({ queryKey: KEY, exact: true });
    },
    onError: (error: unknown) => {
      if (!mounted.current) toast.failure('save the reasoning settings', error);
    },
  });
};

export const useSetPlatformSecret = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      key,
      value,
      force,
    }: {
      key: PlatformSecretKey;
      value: string;
      /** Store a credential the provider refused — see `setSecret`. */
      force?: boolean;
    }) => platformSettingsService.setSecret(key, value, { force }),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  });
};

export const useClearPlatformSecret = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (key: PlatformSecretKey) => platformSettingsService.clearSecret(key),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
    onError: (error: unknown) => toast.failure('clear that credential', error),
  });
};

export const useTestPlatformStorage = () =>
  useMutation({
    mutationFn: (input: DefaultStorageInput) => platformSettingsService.testStorage(input),
  });

export const useUpdatePlatformSearchDeadline = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: PlatformSearchDeadlineInput) =>
      platformSettingsService.updateSearchDeadline(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
    onError: (error: unknown) => toast.failure('save the search time limit', error),
  });
};
