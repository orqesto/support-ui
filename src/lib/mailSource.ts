/**
 * Which kind of mailbox a message source is. A Microsoft 365 mailbox is a source of type `email`
 * whose config carries a Microsoft sign-in (`config.email.oauth.provider`), so the type alone
 * would call it IMAP. Its own file: tests mock integrations.service with partial factories.
 */
type MailSource = { type?: string; mailboxAddress?: string | null; config?: unknown };

export const MICROSOFT_LABEL = 'Microsoft 365';

const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** The mailbox address and the name the person signs in with; null for any other source. */
export const microsoftAddresses = (
  source: MailSource
): { address: string; signInName: string } | null => {
  if (source.type !== 'email') return null;
  const email = record(record(source.config).email);
  const oauth = record(email.oauth);
  if (oauth.provider !== 'microsoft') return null;
  const signInName = text(email.user);
  const address = [text(source.mailboxAddress), text(oauth.address), signInName].find(Boolean);
  return { address: address ?? '', signInName };
};

export const isMicrosoftSource = (source: MailSource): boolean =>
  microsoftAddresses(source) !== null;

export const mailSourceLabel = (source: MailSource): string => {
  if (source.type === 'gmail') return 'Gmail';
  return isMicrosoftSource(source) ? MICROSOFT_LABEL : 'Email (SMTP/IMAP)';
};
