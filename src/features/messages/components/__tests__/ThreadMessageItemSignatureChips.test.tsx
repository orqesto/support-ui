/** Thread attachment chips leave out signature images, like the Files tab count and list. */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import type { MessageEvent } from '@/types';
import { ThreadMessageItem } from '../ThreadMessageItem';

vi.mock('@/features/messages/hooks/useMessageHtml', () => ({
  useMessageHtml: () => ({ data: null, isLoading: false }),
}));
vi.mock('@/components/shared/TranslateButton', () => ({ TranslateButton: () => null }));

afterEach(cleanup);

const msg = {
  id: 1,
  conversationId: 10,
  type: 'inbound',
  content: 'See attached.',
  authorEmail: 'anna@customer.example',
  channel: 'email',
  sentAt: '2026-08-18T17:50:00Z',
  createdAt: '2026-08-18T17:50:00Z',
  metadata: null,
  recipients: null,
} as unknown as MessageEvent;

const att = (id: number, name: string, signature?: boolean) =>
  ({
    id,
    originalFilename: name,
    filename: `s${id}`,
    mimeType: 'application/pdf',
    size: 10,
    signature,
  }) as never;

describe('ThreadMessageItem attachment chips', () => {
  it('hides signature images, keeps real files', () => {
    const { container } = render(
      <ThreadMessageItem
        msg={msg}
        attachments={[att(1, 'quote.pdf', false), att(2, 'image001.png', true), att(3, 'old.pdf')]}
      />
    );
    expect(container.textContent).toContain('quote.pdf');
    expect(container.textContent).toContain('old.pdf');
    expect(container.textContent).not.toContain('image001.png');
  });

  it('only signature images ⇒ no chip row at all', () => {
    const { container } = render(
      <ThreadMessageItem msg={msg} attachments={[att(2, 'image001.png', true)]} />
    );
    expect(container.textContent).not.toContain('image001.png');
  });
});
