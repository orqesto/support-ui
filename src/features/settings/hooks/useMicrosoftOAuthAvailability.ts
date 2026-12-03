import { useEffect, useState } from 'react';
import { microsoftOAuthService } from '@/features/settings/services/microsoft-oauth.service';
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
 * Whether the Microsoft 365 card is shown. Also while a full-page sign-in is being finished (the
 * card finishes it), and for a mailbox that is already connected: it must stay manageable.
 */
export const useMicrosoftCard = (
  integrations: readonly { type: string; config?: unknown }[]
): { visible: boolean; canConnect: boolean } => {
  const canConnect = useMicrosoftOAuthAvailability() === true;
  const [cameBack] = useState(() => microsoftOAuthService.hasPendingRedirectResult());
  return { canConnect, visible: canConnect || cameBack || integrations.some(isMicrosoftSource) };
};
