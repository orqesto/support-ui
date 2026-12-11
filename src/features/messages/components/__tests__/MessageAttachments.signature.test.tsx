/**
 * Signature images (logos and banners from the customer's mail signature) are grouped under one
 * collapsed toggle in the FILES tab. A normal file, even a pasted image, stays in the list.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MessageAttachments } from '../MessageAttachments';

afterEach(cleanup);

const file = (id: number, name: string, mimeType: string, signature?: boolean) =>
  ({
    id,
    originalFilename: name,
    filename: `s${id}`,
    mimeType,
    size: 2048,
    ...(signature === undefined ? {} : { signature }),
  }) as never;

const renderList = (list: unknown[]) =>
  render(<MessageAttachments message={{ id: 1 } as never} preloadedAttachments={list as never} />);

describe('FILES tab signature group', () => {
  it('signature group collapsed with count', async () => {
    renderList([
      file(1, 'report.pdf', 'application/pdf', false),
      file(2, 'image001.png', 'image/png', true),
      file(3, 'image002.png', 'image/png', true),
      file(4, 'image003.png', 'image/png', true),
    ]);
    const toggle = screen.getByRole('button', { name: /Signature images \(3\)/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText('report.pdf')).toBeVisible();
    expect(screen.getByText('image001.png')).not.toBeVisible();
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('image001.png')).toBeVisible();
  });

  it('only signature images ⇒ the group alone, not "No attachments"', () => {
    renderList([file(2, 'image001.png', 'image/png', true)]);
    expect(screen.getByRole('button', { name: /Signature images \(1\)/ })).toBeInTheDocument();
    expect(screen.queryByText('No attachments')).not.toBeInTheDocument();
  });

  it('no group when none', () => {
    renderList([
      file(1, 'report.pdf', 'application/pdf'),
      file(2, 'image001.png', 'image/png', false),
    ]);
    expect(screen.queryByText(/Signature images/)).not.toBeInTheDocument();
    expect(screen.getByText('image001.png')).toBeVisible();
  });
});
