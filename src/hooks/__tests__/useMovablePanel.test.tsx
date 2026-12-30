/** What is typed in a panel survives the move between its two places — with the focus and the scroll. */
import { StrictMode, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useMovablePanel } from '../useMovablePanel';

const mounts = vi.fn();
const Note = () => {
  const [text, setText] = useState('');
  useState(() => {
    mounts();
    return null;
  });
  return (
    <div data-testid="scroller" style={{ overflow: 'auto', height: 20 }}>
      <input aria-label="Note" value={text} onChange={(event) => setText(event.target.value)} />
      <input type="email" aria-label="Mail" defaultValue="a@example.test" />
      <div contentEditable suppressContentEditableWarning aria-label="Reply">
        some rich text
      </div>
    </div>
  );
};
const pressed = vi.fn();
const Page = ({ wide, open = true }: { wide: boolean; open?: boolean }) => {
  const panel = useMovablePanel(open ? <Note /> : null);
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
    mounts.mockClear();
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
    // Built once: a second build is what lost the text.
    expect(mounts).toHaveBeenCalledTimes(1);
  });

  it('typing goes on where it was: the focus and the caret move with the field', async () => {
    const { rerender } = render(<Page wide={false} />);
    const note = screen.getByLabelText<HTMLInputElement>('Note');
    await userEvent.type(note, 'half a note');
    note.setSelectionRange(4, 6);
    expect(document.activeElement).toBe(note);
    rerender(<Page wide />);
    // The same element, still the one that takes the keys — not the page (single-key shortcuts).
    expect(screen.getByLabelText('Note')).toBe(note);
    expect(document.activeElement).toBe(note);
    expect([note.selectionStart, note.selectionEnd]).toEqual([4, 6]);
    await userEvent.keyboard('X');
    expect(note).toHaveValue('halfX note');
  });

  it('a rich-text selection moves with it', () => {
    const { rerender } = render(<Page wide={false} />);
    const reply = screen.getByLabelText('Reply');
    const text = reply.firstChild as Text;
    reply.focus();
    document.getSelection()?.setBaseAndExtent(text, 5, text, 9);
    rerender(<Page wide />);
    const selection = document.getSelection();
    expect(document.activeElement).toBe(reply);
    expect([selection?.anchorNode, selection?.anchorOffset, selection?.focusOffset]).toEqual([
      text,
      5,
      9,
    ]);
  });

  it('a scrolled box stays where it was scrolled to', () => {
    const { rerender } = render(<Page wide={false} />);
    const scroller = screen.getByTestId('scroller');
    // jsdom keeps what is set; a browser resets it when the box leaves the document.
    const set = vi.spyOn(scroller, 'scrollTop', 'set');
    scroller.scrollTop = 140;
    set.mockClear();
    rerender(<Page wide />);
    expect(set).toHaveBeenCalledWith(140);
  });

  it('CONTROL: focus elsewhere on the page is left alone', () => {
    const { rerender } = render(
      <>
        <button type="button">Elsewhere</button>
        <Page wide={false} />
      </>
    );
    screen.getByRole('button', { name: 'Elsewhere' }).focus();
    rerender(
      <>
        <button type="button">Elsewhere</button>
        <Page wide />
      </>
    );
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Elsewhere' }));
  });

  it('a field with no caret of its own (email): focused again, and the page selection is left alone', () => {
    const { rerender } = render(<Page wide={false} />);
    const mail = screen.getByLabelText<HTMLInputElement>('Mail');
    mail.focus();
    // What a browser reports for a focused field: a selection at the field's parent.
    const parent = mail.parentElement as HTMLElement;
    document.getSelection()?.setBaseAndExtent(parent, 1, parent, 1);
    const put = vi.spyOn(Selection.prototype, 'setBaseAndExtent');
    rerender(<Page wide />);
    expect(document.activeElement).toBe(mail);
    // Put back, it takes the caret out of the field: typing stops until the field is pressed.
    expect(put).not.toHaveBeenCalled();
    put.mockRestore();
  });

  it('a place that goes and comes back later is not a move: nothing was held, the focus is not taken', async () => {
    const Hideable = ({ shown }: { shown: boolean }) => {
      const panel = useMovablePanel(<Note />);
      return (
        <div>
          <main>{shown && panel.slot}</main>
          {panel.content}
        </div>
      );
    };
    const { rerender } = render(<Hideable shown />);
    const note = screen.getByLabelText('Note');
    note.focus();
    rerender(<Hideable shown={false} />);
    await Promise.resolve();
    expect(document.activeElement).toBe(document.body);
    rerender(<Hideable shown />);
    // The same field (what is typed stays), and no focus pulled to it on its own.
    expect(screen.getByLabelText('Note')).toBe(note);
    expect(document.activeElement).toBe(document.body);
  });

  it('a field that takes the focus in the same step as the move (a dialog opening) keeps it', () => {
    const WithDialog = ({ wide }: { wide: boolean }) => {
      const panel = useMovablePanel(<Note />);
      return (
        <div>
          {/* eslint-disable-next-line jsx-a11y/no-autofocus */}
          {wide && <input autoFocus aria-label="Dialog field" />}
          <main>{!wide && panel.slot}</main>
          {wide && <aside>{panel.slot}</aside>}
          {panel.content}
        </div>
      );
    };
    const { rerender } = render(<WithDialog wide={false} />);
    screen.getByLabelText('Note').focus();
    rerender(<WithDialog wide />);
    expect(document.activeElement).toBe(screen.getByLabelText('Dialog field'));
  });

  describe('a movable panel inside a movable panel (the thread and its tabs)', () => {
    const Thread = ({ beside }: { beside: boolean }) => {
      const tabs = useMovablePanel(<Note />);
      return (
        <div data-testid="thread">
          <div>{!beside && tabs.slot}</div>
          {beside && <aside>{tabs.slot}</aside>}
          {tabs.content}
        </div>
      );
    };
    const Both = ({ split, wide }: { split: boolean; wide: boolean }) => {
      const thread = useMovablePanel(<Thread beside={!split && wide} />);
      return (
        <>
          {split && <section data-testid="pane">{thread.slot}</section>}
          {!split && <section data-testid="over">{thread.slot}</section>}
          {thread.content}
        </>
      );
    };

    it('both move in one step: typing still goes on in the field, at its caret', async () => {
      // Split layout crossing 1024px: the page's width answer comes a moment before the
      // thread's own, so the first step moves the thread AND its tabs, the second the tabs back.
      const { rerender } = render(<Both split wide />);
      const note = screen.getByLabelText<HTMLInputElement>('Note');
      await userEvent.type(note, 'half a note');
      note.setSelectionRange(4, 6);
      rerender(<Both split={false} wide />);
      await Promise.resolve();
      expect(screen.getByTestId('over').contains(note)).toBe(true);
      expect(document.activeElement).toBe(note);
      rerender(<Both split={false} wide={false} />);
      await Promise.resolve();
      expect(screen.getByLabelText('Note')).toBe(note);
      expect(document.activeElement).toBe(note);
      expect([note.selectionStart, note.selectionEnd]).toEqual([4, 6]);
      await userEvent.keyboard('X');
      expect(note).toHaveValue('halfX note');
    });

    it('both move in one step with the focus elsewhere (the layout switch): the inner scroll is put back', async () => {
      const { rerender } = render(<Both split wide />);
      const scroller = screen.getByTestId('scroller');
      // As a browser has it (jsdom keeps what is set): out of the document a box is at 0, and
      // setting it there leaves it at 0 — it comes back unscrolled.
      let top = 140;
      Object.defineProperty(scroller, 'scrollTop', {
        configurable: true,
        get: () => (scroller.isConnected ? top : 0),
        set: (next: number) => {
          top = scroller.isConnected ? next : 0;
        },
      });
      rerender(<Both split={false} wide />);
      await Promise.resolve();
      expect(scroller.scrollTop).toBe(140);
    });

    it('what was put back at once is not set a second time, over what the step did since', async () => {
      const { rerender } = render(<Both split wide />);
      // The thread's own scrolled box moves with the outer panel and is back at once; the tabs'
      // box (the inner panel) is not in the document yet and is put back after the step.
      const thread = screen.getByTestId('thread');
      const scroller = screen.getByTestId('scroller');
      const threadSet = vi.spyOn(thread, 'scrollTop', 'set');
      const innerSet = vi.spyOn(scroller, 'scrollTop', 'set');
      thread.scrollTop = 50;
      scroller.scrollTop = 140;
      threadSet.mockClear();
      innerSet.mockClear();
      rerender(<Both split={false} wide />);
      await Promise.resolve();
      expect(innerSet).toHaveBeenCalledWith(140);
      expect(threadSet.mock.calls).toEqual([[50]]);
    });

    it('CONTROL: only the outer one moves — nothing is put off, the focus is back at once', () => {
      const { rerender } = render(<Both split wide={false} />);
      const note = screen.getByLabelText('Note');
      note.focus();
      rerender(<Both split={false} wide={false} />);
      expect(document.activeElement).toBe(note);
    });
  });

  it('StrictMode (effects run twice): the panel is not taken out and put back', async () => {
    render(
      <StrictMode>
        <Page wide={false} />
      </StrictMode>
    );
    const note = screen.getByLabelText('Note');
    await userEvent.type(note, 'kept');
    expect(document.activeElement).toBe(note);
    expect(note).toHaveValue('kept');
  });

  it('a panel with nothing in it draws nothing, and one that closes is gone', () => {
    const { rerender, unmount } = render(<Page wide open={false} />);
    expect(screen.queryByLabelText('Note')).toBeNull();
    rerender(<Page wide />);
    expect(screen.getByLabelText('Note')).toBeInTheDocument();
    rerender(<Page wide open={false} />);
    expect(screen.queryByLabelText('Note')).toBeNull();
    unmount();
    expect(document.body.querySelector('input')).toBeNull();
  });
});
