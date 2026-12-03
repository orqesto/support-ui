import { useEffect } from 'react';
import { useBackendVersion } from '@/hooks/useBackendVersion';
import { useHipaaModeStore } from '@/stores/hipaaModeStore';

/** True only when the server said HIPAA mode is on. */
export const useHipaaMode = (): boolean => useHipaaModeStore((state) => state.hipaaMode);

/** Mounted once, in App: puts the server's answer where every screen reads it. */
export const useSettleHipaaMode = (): void => {
  const { data, isPending } = useBackendVersion();
  const on = data?.hipaaMode === true;
  useEffect(() => {
    if (!isPending) useHipaaModeStore.getState().settle(on);
  }, [isPending, on]);
};
