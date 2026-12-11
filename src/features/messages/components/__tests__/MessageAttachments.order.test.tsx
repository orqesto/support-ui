/** The viewer counts and steps in the order the list shows: normal files first, signature images last. */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';

vi.mock('@/lib/api-client', () => ({ apiClient: { get: vi.fn() } }));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn() } }));

import { MessageAttachments } from '../MessageAttachments';

afterEach(cleanup);

const image = (id: number, name: string, signature: boolean) => ({
  id,
  originalFilename: name,
  filename: `s${id}`,
  mimeType: 'image/jpeg',
  size: 2048,
  signature,
});
// API order puts a signature image between two normal files.
const api = [image(1, 'one.jpg', false), image(2, 'logo.jpg', true), image(3, 'three.jpg', false)];

describe('Files tab viewer order', () => {
  it('the second listed file is "2 of 3", and next lands on the logo last', () => {
    render(<MessageAttachments message={{ id: 1 } as never} preloadedAttachments={api as never} />);
    fireEvent.click(screen.getByRole('button', { name: 'Preview three.jpg' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('2 of 3')).toBeTruthy();
    fireEvent.keyDown(document.body, { key: 'ArrowRight' });
    expect(within(screen.getByRole('dialog')).getByText('3 of 3')).toBeTruthy();
  });
});
