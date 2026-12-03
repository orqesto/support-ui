import { useEffect, useState } from 'react';
import { microsoftOAuthService } from '@/features/settings/services/microsoft-oauth.service';
import { useMicrosoftConnectBusy } from '@/features/settings/stores/microsoftConnectStore';
import { isMicrosoftSource } from '@/lib/mailSource';

/**
 * Can this server connect Microsoft 365 mailboxes? Any plan may. `null` until known and after an
 * error: unlike Gmail, only an explicit `true` shows the option (an older server has no such route).
 */
export const useMicrosoftOAuthAvailability = (): boolean | null => {
  const [available, setAvailable] = useState<boolean | null>(null);
  useEffect(() => {
    let active = true;
    microsoftOAuthService
      .getConfig()
      .then((config) => {
        if (active) setAvailable(config.available === true);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);
  return available;
};

/**
 * Whether the Microsoft 365 card is shown. Also while a sign-in is under way, came back, or has a
 * result to show, and for a mailbox that is already connected: it must stay manageable.
 */
export const useMicrosoftCard = (
  integrations: readonly { type: string; config?: unknown }[]
): { visible: boolean; canConnect: boolean; busy: boolean } => {
  const canConnect = useMicrosoftOAuthAvailability() === true;
  const underWay = useMicrosoftConnectBusy();
  const busy = underWay || microsoftOAuthService.hasPendingRedirectResult();
  return { canConnect, busy, visible: canConnect || busy || integrations.some(isMicrosoftSource) };
};
