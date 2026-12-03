/**
 * The server could not read a Microsoft 365 mailbox for the person: a count, a test, a history
 * range. Our own words for each of its codes; null for any other error.
 */
const TEXT: Record<string, string> = {
  MICROSOFT_SIGN_IN_AGAIN:
    'The Microsoft sign-in of this mailbox has ended. Press "Sign in again" on the mailbox.',
  MICROSOFT_TEMPORARY: 'Microsoft is not answering right now. Try again in a few minutes.',
  MICROSOFT_IMAP_OFF:
    'Microsoft does not let Odly open this mailbox. Ask your Microsoft 365 administrator to switch on IMAP for it, then sign in again.',
};

const codeOf = (error: unknown): string => {
  const code = (error as { data?: { code?: unknown } } | null | undefined)?.data?.code;
  return typeof code === 'string' ? code : '';
};

export const microsoftReadText = (error: unknown): string | null =>
  Object.hasOwn(TEXT, codeOf(error)) ? TEXT[codeOf(error)] : null;

export const microsoftSignInEnded = (error: unknown): boolean =>
  codeOf(error) === 'MICROSOFT_SIGN_IN_AGAIN';
