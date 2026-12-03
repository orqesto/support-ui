import { describe, expect, it } from 'vitest';
import { isMicrosoftSource, mailSourceLabel, microsoftAddresses } from '../mailSource';
import { pausedSourceState } from '../pausedSourceState';

const row = {
  type: 'email',
  mailboxAddress: 'help@example.com',
  config: {
    email: { user: 'jane@example.com', oauth: { provider: 'microsoft', address: 'help@example.com' } },
  },
};
const imap = { type: 'email', config: { email: { user: 'a@example.com', host: 'x' } } };

describe('which kind of mailbox a source is', () => {
  it('names a Microsoft mailbox Microsoft 365, never IMAP', () => {
    expect(mailSourceLabel(row)).toBe('Microsoft 365');
    expect(mailSourceLabel(imap)).toBe('Email (SMTP/IMAP)');
    expect(mailSourceLabel({ type: 'gmail', config: row.config })).toBe('Gmail');
  });
  it('reads anything odd as not Microsoft', () => {
    for (const config of [undefined, null, {}, { email: null }, { email: { oauth: 'x' } }])
      expect(isMicrosoftSource({ type: 'email', config })).toBe(false);
  });
  it('gives the address and the sign-in name', () => {
    expect(microsoftAddresses(row)).toEqual({
      address: 'help@example.com',
      signInName: 'jane@example.com',
    });
    expect(microsoftAddresses(imap)).toBeNull();
  });
  it('a new Microsoft mailbox waits for review, as a Gmail one; IMAP does not', () => {
    expect(pausedSourceState({ ...row, enabled: false, lastCheckAt: null })).toBe('awaiting_review');
    expect(pausedSourceState({ ...imap, enabled: false, lastCheckAt: null })).toBe('unknown');
  });
});
