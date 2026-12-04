import type * as StripeJs from '@stripe/stripe-js';
import { useHipaaModeStore } from '@/stores/hipaaModeStore';

/**
 * Stripe's package downloads js.stripe.com as soon as it is imported. In HIPAA mode the browser must
 * not contact Stripe at all, so it is imported only once the server has said the mode is off (or has
 * not answered): at that moment the script loads by itself, as it always has.
 */
let stripePackage: Promise<typeof StripeJs> | undefined;
const getPackage = () => {
  stripePackage ??= import('@stripe/stripe-js').catch((error: unknown) => {
    // Not kept: the next try downloads again.
    stripePackage = undefined;
    throw error;
  });
  return stripePackage;
};

const preload = (state: { settled?: boolean; hipaaMode: boolean }): void => {
  // A failed download is met again, and reported, by the dialog that needs it.
  if (state.settled && !state.hipaaMode) getPackage().catch(() => undefined);
};
preload(useHipaaModeStore.getState());
useHipaaModeStore.subscribe(preload);

export const loadStripe = async (publishableKey: string): Promise<StripeJs.Stripe | null> => {
  if (useHipaaModeStore.getState().hipaaMode) return null;
  const stripe = await getPackage();
  return stripe.loadStripe(publishableKey);
};
