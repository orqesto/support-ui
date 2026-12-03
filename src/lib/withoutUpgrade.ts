import { useHipaaModeStore } from '@/stores/hipaaModeStore';

/** In HIPAA mode nobody can pay here: a sentence loses its offer to upgrade or buy. Off: unchanged. */
export const withoutUpgrade = (text: string): string =>
  useHipaaModeStore.getState().dropUpgrade?.(text) ?? text;
