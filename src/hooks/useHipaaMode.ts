import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useBackendVersion } from '@/hooks/useBackendVersion';
import { useHipaaModeStore } from '@/stores/hipaaModeStore';

/** True only when the server said HIPAA mode is on. */
export const useHipaaMode = (): boolean => useHipaaModeStore((state) => state.hipaaMode);

/**
 * Mounted once, in main.tsx: keeps the version call going until the server has answered or failed
 * for good. The answer itself is stored by that call (useBackendVersion), so a failure or a cleared
 * cache never changes what is known.
 *
 * A change of user or workspace clears the cache (lib/queryClient.ts). A call under way would then
 * answer nobody, so it is asked again as soon as its query is gone. Asking adds it back: no loop.
 */
export const HipaaModeReader = (): null => {
  const { isPending, refetch } = useBackendVersion();
  const cache = useQueryClient().getQueryCache();
  useEffect(() => {
    if (!isPending) useHipaaModeStore.setState({ settled: true });
    return cache.subscribe(() => {
      // The key of useBackendVersion, as the cache writes it.
      if (!cache.get('["backend-version"]')) void refetch();
    });
  });
  return null;
};
