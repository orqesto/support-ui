import { create } from 'zustand';

/**
 * HIPAA mode of this server (`deployment.hipaaMode` of GET /api/health/version), filled once the
 * version call has answered or failed (`useSettleHipaaMode`, App).
 *
 * Only a plain `true` switches anything off here: missing, false or an unreadable answer leaves
 * every screen as it is. The backend does the blocking; this only stops offering what it refuses.
 */
type HipaaModeState = {
  hipaaMode: boolean;
  /** The answer is in (or the call failed for good): what must wait for it may go ahead. */
  settled: boolean;
  settle: (hipaaMode: boolean) => void;
};

export const useHipaaModeStore = create<HipaaModeState>((set) => ({
  hipaaMode: false,
  settled: false,
  settle: (hipaaMode) => set({ hipaaMode, settled: true }),
}));
