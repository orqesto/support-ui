import { forwardRef } from 'react';
import { Turnstile as TurnstileWidget } from '@marsidev/react-turnstile';
import type { TurnstileInstance } from '@marsidev/react-turnstile';
import { logger } from '@/lib/logger';
import { useHipaaModeStore } from '@/stores/hipaaModeStore';

type TurnstileProps = {
  onSuccess: (token: string) => void;
  onError?: () => void;
};

/**
 * Whether a widget can actually be rendered.
 *
 * Without a site key `Turnstile` renders nothing, so `onSuccess` never fires and
 * any caller gating on a token waits forever. Callers must ask this before making
 * a token mandatory — the backend already treats captcha as verify-if-sent for the
 * same reason. HIPAA mode: no widget, so no token is ever asked for.
 */
export const isTurnstileConfigured = (): boolean =>
  Boolean(import.meta.env.VITE_TURNSTILE_SITE_KEY) && !useHipaaModeStore.getState().hipaaMode;

export const Turnstile = forwardRef<TurnstileInstance, TurnstileProps>(
  ({ onSuccess, onError }, ref) => {
    // The widget loads Cloudflare's script: never in HIPAA mode, and not before the server has said
    // which it is (a server that cannot be asked counts as off).
    const { hipaaMode, settled } = useHipaaModeStore();
    const siteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined;

    if (!siteKey) {
      logger.warn('Turnstile site key not configured');
      return null;
    }

    if (!settled || hipaaMode) return null;

    return (
      <TurnstileWidget
        ref={ref}
        siteKey={siteKey}
        onSuccess={onSuccess}
        onError={onError}
        options={{
          theme: 'light',
          size: 'normal',
        }}
      />
    );
  }
);

Turnstile.displayName = 'Turnstile';
