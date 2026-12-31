import { type ComponentType, useEffect, useState, useSyncExternalStore } from 'react';
import { hasIdleLimitSnapshot, onSignOutAtChange } from '@/lib/idleSignOut';

/**
 * Loads the warning only on a server with an automatic sign-out: the others, almost all of them, do
 * not download it with the first page. It loads as soon as the limit is known, not when it is
 * needed: the network may be gone by then. If it cannot be loaded, the sign-out comes without it.
 */
export const IdleSignOutWarningGate = () => {
  const limited = useSyncExternalStore(onSignOutAtChange, hasIdleLimitSnapshot);
  const [loaded, setLoaded] = useState<{ Warning: ComponentType } | null>(null);
  const missing = limited && loaded === null;

  // Not tried again when the warning is due: a chunk that a deploy removed reloads the page
  // (lib/lazyWithReload), and opening the page counts as input, so the sign-out would never come.
  useEffect(() => {
    if (!missing) return;
    import('./IdleSignOutWarning')
      .then((module) => setLoaded({ Warning: module.IdleSignOutWarning }))
      .catch(() => undefined);
  }, [missing]);

  return limited && loaded ? <loaded.Warning /> : null;
};
