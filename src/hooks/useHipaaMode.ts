import { useEffect } from 'react';
import { useBackendVersion } from '@/hooks/useBackendVersion';
import { useHipaaModeStore } from '@/stores/hipaaModeStore';

/** True only when the server said HIPAA mode is on. */
export const useHipaaMode = (): boolean => useHipaaModeStore((state) => state.hipaaMode);

/** Mounted once, in main.tsx: puts the server's answer where every screen reads it. */
export const HipaaModeReader = (): null => {
  const { data, isPending } = useBackendVersion();
  const on = Boolean(data?.hipaaMode);
  useEffect(() => {
    if (!isPending) useHipaaModeStore.setState({ hipaaMode: on, settled: true });
  }, [isPending, on]);
  return null;
};
