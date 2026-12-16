import { getApiErrorMessage, getErrorStatus } from '@/lib/errorMessages';

/**
 * Which half of a Test press failed: saving the lookup (create or update), or the test call.
 *
 * ⛔ NEITHER IS "YOUR SYSTEM". A vendor that cannot be reached is not an error here: the backend
 * answers the test route with 200 and an outcome (`failed`, with the transport reason), which the
 * wizard shows from the outcome. So a press that THROWS failed on the way to Odly or inside it: a
 * 5xx, a dropped connection, a session that could not be renewed. "Could not reach your system"
 * for that (staging, 2026-12-16: a create that failed on the first press, then worked on the
 * second) sends the admin to check a vendor that is working.
 */
export type TestStep = 'save' | 'test';

const FALLBACK: Record<TestStep, string> = {
  save: 'Could not save this lookup, so it was not tested. Your system was not called. Try again.',
  test: 'The test did not finish because Odly did not answer. Try again.',
};

/**
 * ⛔ FE/BE SKEW, which this repo ships by design: a push to `main` deploys this frontend while the
 * backend goes out on a tag, so this code WILL meet a backend that predates the paste route. That
 * backend answers 404 for `/shape`, which must not read as the admin's vendor failing either.
 * Audit pass 6. Only for the paste CALL: a 404 from the save is about the lookup, not the route.
 */
const PASTE_NOT_DEPLOYED =
  'Pasting a response is not available on this workspace yet — it needs the latest ' +
  'version of Odly. Use Test for now, or ask us to update you.';

/** The server's own sentence for a 4xx; ours, naming the failed step, for a 5xx or no answer. */
export const testFailureText = (
  step: TestStep,
  err: unknown,
  how: 'test' | 'paste' = 'test'
): string =>
  how === 'paste' && step === 'test' && getErrorStatus(err) === 404
    ? PASTE_NOT_DEPLOYED
    : (getApiErrorMessage(err) ?? FALLBACK[step]);
