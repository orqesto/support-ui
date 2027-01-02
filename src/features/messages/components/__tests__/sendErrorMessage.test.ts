import { describe, expect, it } from 'vitest';
import {
  replyNotDelivered,
  resolveSendFailureMessage,
} from '@/features/messages/components/sendErrorMessage';

/**
 * What an agent is told when a send fails.
 *
 * The generic "please try again" is fine for a network blip and actively WRONG for a
 * WhatsApp conversation whose 24-hour window has closed: retrying can never succeed, and
 * the agent needs to know a template is the only way through. The BE already sends that
 * copy on a 409 — this decides whether it survives to the screen.
 */
const err = (message: string, status?: number) => Object.assign(new Error(message), { status });

const GENERIC = 'Failed to send. Please try again.';
const WINDOW_CLOSED =
  'WhatsApp only allows free-form replies within 24 hours of the customer’s last message.';

describe('resolveSendFailureMessage', () => {
  it('shows why a Microsoft 365 mailbox cannot send yet, in the server’s words', () => {
    const refusal =
      'Sending from the Microsoft 365 mailbox help@example.com is not available yet, so nothing was sent.';
    expect(resolveSendFailureMessage(err(refusal, 409))).toBe(refusal);
  });

  it('shows the server’s explanation on a 409', () => {
    expect(resolveSendFailureMessage(err(WINDOW_CLOSED, 409))).toBe(WINDOW_CLOSED);
  });

  it('shows it for other client errors too', () => {
    expect(resolveSendFailureMessage(err('Message has no sender information', 400))).toBe(
      'Message has no sender information'
    );
  });

  it('CONTROL: hides server detail on a 5xx', () => {
    // Internals must not leak, and a 500 genuinely IS worth retrying.
    expect(resolveSendFailureMessage(err('Postgres connection refused at 10.0.0.4', 500))).toBe(
      GENERIC
    );
  });

  it('falls back to generic when there is no status (network failure)', () => {
    expect(resolveSendFailureMessage(err('Network Error'))).toBe(GENERIC);
  });

  it('falls back to generic on a non-Error rejection', () => {
    expect(resolveSendFailureMessage('something odd')).toBe(GENERIC);
    expect(resolveSendFailureMessage(undefined)).toBe(GENERIC);
  });

  it('falls back to generic when a 4xx carries an empty message', () => {
    // An empty string must not render as a blank error box.
    expect(resolveSendFailureMessage(err('', 422))).toBe(GENERIC);
  });
});

describe('replyNotDelivered: a reply that was saved and refused in HIPAA mode', () => {
  const refused = (status: number, data: Record<string, unknown>) =>
    Object.assign(new Error('x'), { status, data });
  const body = {
    error: 'Off in HIPAA mode',
    code: 'HIPAA_MODE_BLOCKED',
    eventId: 7,
    uncertain: false,
    retryable: false,
    warnings: ['files_not_stored'],
  };

  it('names the saved reply, says why, offers no retry and keeps the files warning', () => {
    expect(replyNotDelivered(refused(403, body))).toEqual({
      eventId: 7,
      uncertain: false,
      sentence: 'Off in HIPAA mode',
      retryable: false,
      filesNotStored: true,
    });
  });

  it('is null when nothing was saved, and for any other 403', () => {
    expect(replyNotDelivered(refused(403, { ...body, eventId: undefined }))).toBeNull();
    expect(replyNotDelivered(refused(403, { ...body, code: 'PERMISSION_DENIED' }))).toBeNull();
  });
});
