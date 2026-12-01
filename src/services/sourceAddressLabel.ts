/**
 * The address a mail source answers on, for display. `mailboxAddress` (the canonical
 * column on the integration row) wins; then the address inside the masked config —
 * nested `gmail.user` for OAuth rows, root `user` for IMAP — and `name` last, which on
 * Gmail rows written before the bare-address name still carries the legacy `Gmail-`
 * prefix.
 *
 * Lives outside `integrations.service` on purpose: that module is `vi.mock`ed by ~60
 * test files with partial factories, and a new export there breaks every one of them.
 */
export const sourceAddressLabel = (source: {
  name: string;
  mailboxAddress?: string | null;
  config?: unknown;
}): string => {
  const cfg = (source.config ?? {}) as { user?: unknown; gmail?: { user?: unknown } };
  const gmailUser = cfg.gmail?.user;
  const configUser =
    typeof gmailUser === 'string' && gmailUser !== ''
      ? gmailUser
      : typeof cfg.user === 'string' && cfg.user !== ''
        ? cfg.user
        : undefined;
  const mailbox =
    typeof source.mailboxAddress === 'string' && source.mailboxAddress !== ''
      ? source.mailboxAddress
      : undefined;
  return mailbox ?? configUser ?? source.name;
};
