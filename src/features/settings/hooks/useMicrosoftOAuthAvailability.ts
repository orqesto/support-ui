import { useEffect, useState } from 'react';
import { microsoftOAuthService } from '@/features/settings/services/microsoft-oauth.service';
import { useMicrosoftConnectBusy, useMicrosoftConnectedRow } from '@/features/settings/stores/microsoftConnectStore';
import { isMicrosoftSource } from '@/lib/mailSource';
import type { Integration } from '@/services/integrations.service';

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
  integrations: readonly { id: number; type: string; config?: unknown }[]
): {
  visible: boolean;
  canConnect: boolean;
  busy: boolean;
  /** Connected just now, but left out of the list of the selected team. */
  connectedRow: Integration | null;
} => {
  const canConnect = useMicrosoftOAuthAvailability() === true;
  const underWay = useMicrosoftConnectBusy();
  const busy = underWay || microsoftOAuthService.hasPendingRedirectResult();
  const connectedRow = useMicrosoftConnectedRow(integrations);
  return {
    canConnect,
    busy,
    connectedRow,
    visible: canConnect || busy || connectedRow !== null || integrations.some(isMicrosoftSource),
  };
};
