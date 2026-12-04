/**
 * A reply the receiving server sent back (a Microsoft 365 mailbox's bounce, `metadata.returnedMail`,
 * Task 8): the bubble's existing "Not delivered" line also says why, in short. Never the raw report
 * (server names, ids, links). Without `returnedMail` nothing changes.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { MessageEvent } from '@/types';
import { ThreadMessageItem } from '../ThreadMessageItem';
import { returnedMailText } from '../deliveryState';

vi.mock('@/features/messages/hooks/useMessageHtml', () => ({
  useMessageHtml: () => ({ data: null, isLoading: false }),
}));
vi.mock('@/components/shared/TranslateButton', () => ({ TranslateButton: () => null }));
afterEach(cleanup);

const EXCHANGE =
  'smtp;550 5.7.708 Service unavailable. Access denied, traffic not accepted from this IP. For more information please go to http://help.mail.example.com/fwlink/?LinkId=526653 AS(7230) [DB9PR05MB8123.eurprd05.prod.outlook.com 2026-12-03T14:02:11.402Z 08DE31A7F2C4B9D1]';
const returned = (over: Record<string, unknown> = {}) => ({
  noticeMessageId: 'ndr-1@example.com',
  recipients: ['customer@example.com'],
  status: '5.7.708',
  reason: EXCHANGE,
  ...over,
});
const reply = (metadata: Record<string, unknown> | null) =>
  ({
    id: 41, conversationId: 10, type: 'agent_reply', content: 'Your parcel ships tomorrow.',
    authorId: 7, authorEmail: 'support@example.com', authorName: 'Ana', channel: 'email',
    sentAt: '2026-12-03T10:00:00Z', createdAt: '2026-12-03T10:00:00Z', metadata, recipients: null,
  }) as unknown as MessageEvent;
const status = () => screen.getByRole('status');

describe('a returned reply says why', () => {
  it('status code and the first words of the reason, nothing of the raw report', () => {
    render(
      <ThreadMessageItem
        msg={reply({ delivered: false, sendPermanent: true, transportFailedAt: 'x', returnedMail: returned() })}
      />
    );
    expect(status()).toHaveTextContent('Not delivered');
    expect(status()).toHaveTextContent(
      'Returned by the receiving server: 5.7.708 Service unavailable. Access denied, traffic not accepted from this IP.'
    );
    expect(status()).toHaveTextContent(/cannot help/);
    for (const raw of ['smtp;', '550 5.7', 'http', 'example.com', 'outlook.com', 'AS(7230)', '08DE31A7', 'For more information'])
      expect(status().textContent).not.toContain(raw);
  });

  it('a reason without closing punctuation ends its sentence before the next one', () => {
    render(
      <ThreadMessageItem
        msg={reply({ delivered: false, sendPermanent: true, returnedMail: returned({ status: '5.1.1', reason: null }) })}
      />
    );
    expect(status()).toHaveTextContent('Returned by the receiving server: 5.1.1. Sending this reply again cannot help');
  });

  it('CONTROL: a reason that ends in "." gets no second one', () => {
    render(
      <ThreadMessageItem
        msg={reply({ delivered: false, sendPermanent: true, returnedMail: returned() })}
      />
    );
    expect(status()).toHaveTextContent('traffic not accepted from this IP. Sending this reply again');
    expect(status().textContent).not.toContain('..');
  });

  it('a temporary one keeps Resend, and says why', () => {
    render(
      <ThreadMessageItem
        msg={reply({ delivered: false, returnedMail: returned({ status: '4.4.7', reason: 'smtp;450 4.4.7 Message expired' }) })}
        onResend={vi.fn()}
      />
    );
    expect(status()).toHaveTextContent('Returned by the receiving server: 4.4.7 Message expired.');
    expect(screen.getByRole('button', { name: /^Resend the reply/ })).toBeInTheDocument();
  });

  it('CONTROL: without returnedMail the line is as before', () => {
    render(<ThreadMessageItem msg={reply({ delivered: false, sendFailedAt: 'x' })} />);
    expect(status().textContent).toBe('Not delivered');
  });

  it('CONTROL: a delivered reply shows no reason, even with a stale returnedMail', () => {
    render(<ThreadMessageItem msg={reply({ delivered: true, returnedMail: returned() })} />);
    expect(screen.getByText('✓ Sent')).toBeInTheDocument();
    expect(screen.queryByText(/Returned by/)).toBeNull();
  });

  it('the line can wrap on a narrow screen', () => {
    render(<ThreadMessageItem msg={reply({ delivered: false, returnedMail: returned() })} />);
    expect(status()).toHaveClass('flex-wrap');
  });
});

describe('returnedMailText', () => {
  it.each([
    [undefined, null],
    [null, null],
    ['text', null],
    [{}, 'Returned by the receiving server.'],
    [{ status: '5.1.1', reason: null }, 'Returned by the receiving server: 5.1.1.'],
    [{ status: null, reason: 'smtp;550 User unknown' }, 'Returned by the receiving server: User unknown.'],
    [{ status: '<b>5</b>', reason: 42 }, 'Returned by the receiving server.'],
    [{ status: '5.1.1', reason: 'smtp; 550 #5.1.1 Recipient\r\nnot found' }, 'Returned by the receiving server: 5.1.1 Recipient not found.'],
    [{ status: null, reason: 'smtp;550 Host 10.1.2.3 refused. Try later' }, 'Returned by the receiving server: Host 10.1.2.3 refused. Try later.'],
    [{ status: null, reason: 'Mailbox full!' }, 'Returned by the receiving server: Mailbox full!'],
    [{ status: null, reason: 'Mailbox full?' }, 'Returned by the receiving server: Mailbox full?'],
  ])('%j', (value, text) => {
    expect(returnedMailText({ metadata: { returnedMail: value } } as never)).toBe(text);
  });

  it('a long reason is cut short', () => {
    const text = returnedMailText({
      metadata: { returnedMail: { status: '5.0.0', reason: 'word '.repeat(80) } },
    } as never);
    expect(text?.length).toBeLessThanOrEqual(200);
    expect(text?.endsWith('…')).toBe(true);
  });
});
