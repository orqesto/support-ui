/** What is typed in the thread's side panel survives the switch between its two places. */
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useMovablePanel } from '../useMovablePanel';

const Note = () => {
  const [text, setText] = useState('');
  return <input aria-label="Note" value={text} onChange={(event) => setText(event.target.value)} />;
};
const pressed = vi.fn();
const Page = ({ wide }: { wide: boolean }) => {
  const panel = useMovablePanel(<Note />);
  return (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions, jsx-a11y/click-events-have-key-events
    <div onClick={pressed}>
      <main>{!wide && panel.slot}</main>
      {wide && <aside>{panel.slot}</aside>}
      {panel.content}
    </div>
  );
};

describe('useMovablePanel', () => {
  it('moves the panel to the other place with the typed text, and back', async () => {
    const { rerender } = render(<Page wide={false} />);
    await userEvent.type(within(screen.getByRole('main')).getByLabelText('Note'), 'half a note');
    expect(pressed).toHaveBeenCalled();
    rerender(<Page wide />);
    expect(within(screen.getByRole('complementary')).getByLabelText('Note')).toHaveValue(
      'half a note'
    );
    expect(within(screen.getByRole('main')).queryByLabelText('Note')).toBeNull();
    rerender(<Page wide={false} />);
    expect(within(screen.getByRole('main')).getByLabelText('Note')).toHaveValue('half a note');
  });

  it('leaves nothing behind when the thread closes', () => {
    const { unmount } = render(<Page wide />);
    unmount();
    expect(screen.queryByLabelText('Note')).toBeNull();
  });
});
