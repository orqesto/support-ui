/** The "Left out" list opens per draft: a new draft starts collapsed. */
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { AiDraftNoteNotices, type DraftNoteInfo } from '../AiDraftNoteNotices';

afterEach(cleanup);

const info = (...leftOut: string[]): DraftNoteInfo => ({
  leftOut,
  unchecked: false,
  leakWarning: false,
});

describe('AiDraftNoteNotices', () => {
  it('keeps the list open while the same draft re-renders', () => {
    const first = info('a', 'b');
    const { rerender } = render(<AiDraftNoteNotices info={first} />);
    fireEvent.click(screen.getByRole('button'));
    rerender(<AiDraftNoteNotices info={first} />);
    expect(screen.getByRole('button')).toHaveTextContent('a; b');
  });

  it('a different draft starts collapsed', () => {
    const { rerender } = render(<AiDraftNoteNotices info={info('a', 'b')} />);
    fireEvent.click(screen.getByRole('button'));
    rerender(<AiDraftNoteNotices info={info('c', 'd', 'e')} />);
    expect(screen.getByRole('button')).toHaveTextContent('c +2 more');
  });
});
