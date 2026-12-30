/**
 * The open thread keeps its state when the split layout loses its room (the window goes below
 * 1024px) and the thread moves from the pane beside the list to the slide-over, and back.
 */
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DetailPlaces } from '../DetailPanels';

const built = vi.fn();
const Thread = () => {
  const [note, setNote] = useState('');
  useState(() => {
    built();
    return null;
  });
  return (
    <input
      aria-label="Thread note"
      value={note}
      onChange={(event) => setNote(event.target.value)}
    />
  );
};
const places = (props: { split: boolean; open?: boolean; phone?: boolean; board?: boolean }) => (
  <DetailPlaces
    detail={props.open === false ? null : <Thread />}
    split={props.split}
    paneWhenEmpty={props.board !== true}
    mayOverlay={props.phone !== true}
    onBackdropClick={vi.fn()}
  />
);

describe('DetailPlaces', () => {
  it('split → slide-over → split: one thread, the half-written note still in it', async () => {
    built.mockClear();
    const { rerender } = render(places({ split: true }));
    const pane = screen.getByRole('complementary', { name: 'Thread detail' });
    await userEvent.type(within(pane).getByLabelText('Thread note'), 'call them back');
    rerender(places({ split: false }));
    expect(screen.queryByRole('complementary', { name: 'Thread detail' })).toBeNull();
    expect(
      within(screen.getByTestId('detail-slide-over')).getByLabelText('Thread note')
    ).toHaveValue('call them back');
    rerender(places({ split: true }));
    expect(
      within(screen.getByRole('complementary', { name: 'Thread detail' })).getByLabelText(
        'Thread note'
      )
    ).toHaveValue('call them back');
    expect(built).toHaveBeenCalledTimes(1);
  });

  it('split with no thread: the pane says what it is for; the board shows none', () => {
    const { rerender } = render(places({ split: true, open: false }));
    expect(screen.getByText('Select a thread to read it here.')).toBeInTheDocument();
    rerender(places({ split: true, open: false, board: true }));
    expect(screen.queryByRole('complementary', { name: 'Thread detail' })).toBeNull();
  });

  it('no thread: no slide-over and no backdrop', () => {
    render(places({ split: false, open: false }));
    expect(screen.queryByTestId('detail-slide-over')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
  });

  it('a phone (every thread is its own page): the thread is not built at all', () => {
    built.mockClear();
    render(places({ split: false, phone: true }));
    expect(screen.queryByTestId('detail-slide-over')).toBeNull();
    expect(built).not.toHaveBeenCalled();
  });

  it('the backdrop still closes', async () => {
    const onBackdropClick = vi.fn();
    render(
      <DetailPlaces
        detail={<Thread />}
        split={false}
        paneWhenEmpty
        mayOverlay
        onBackdropClick={onBackdropClick}
      />
    );
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onBackdropClick).toHaveBeenCalledTimes(1);
  });
});
