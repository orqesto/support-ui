import { useLayoutEffect, useRef, useState, type MutableRefObject, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * What a move through the document takes from a panel although its state stays: the browser drops
 * the focus of an element that leaves the document, and a scrolled box comes back at the top.
 */
type Kept = {
  focused: HTMLElement | null;
  /** A text field's caret: start, end, direction. */
  caret: [number, number, 'forward' | 'backward' | 'none'] | null;
  /** A rich-text editor's selection (the nodes stay the same objects through the move). */
  range: { anchor: Node; anchorOffset: number; focus: Node; focusOffset: number } | null;
  scrolled: { element: Element; top: number; left: number }[];
};

const caretOf = (element: HTMLElement | null): Kept['caret'] => {
  if (!(element instanceof HTMLInputElement) && !(element instanceof HTMLTextAreaElement)) {
    return null;
  }
  try {
    const { selectionStart, selectionEnd, selectionDirection } = element;
    return selectionStart === null || selectionEnd === null
      ? null
      : [selectionStart, selectionEnd, selectionDirection ?? 'none'];
  } catch {
    // An input type with no caret (a checkbox, a number field in some browsers).
    return null;
  }
};

const keep = (host: HTMLElement): Kept => {
  const active = document.activeElement;
  const focused = active instanceof HTMLElement && host.contains(active) ? active : null;
  const selection = document.getSelection();
  const range =
    selection?.anchorNode && selection.focusNode && host.contains(selection.anchorNode)
      ? {
          anchor: selection.anchorNode,
          anchorOffset: selection.anchorOffset,
          focus: selection.focusNode,
          focusOffset: selection.focusOffset,
        }
      : null;
  const scrolled: Kept['scrolled'] = [];
  for (const element of host.querySelectorAll('*')) {
    if (element.scrollTop !== 0 || element.scrollLeft !== 0) {
      scrolled.push({ element, top: element.scrollTop, left: element.scrollLeft });
    }
  }
  return { focused, caret: caretOf(focused), range, scrolled };
};

const giveBack = ({ focused, caret, range, scrolled }: Kept): void => {
  for (const { element, top, left } of scrolled) {
    element.scrollTop = top;
    element.scrollLeft = left;
  }
  if (!focused?.isConnected) return;
  // Only where the move left the focus nowhere: never away from what was focused since.
  const active = document.activeElement;
  if (active !== null && active !== document.body && active !== focused) return;
  focused.focus({ preventScroll: true });
  if (focused instanceof HTMLInputElement || focused instanceof HTMLTextAreaElement) {
    // A field keeps its caret itself where it has one (not an email or number field). The
    // page's selection is not put back for it: for a focused field the browser reports the
    // field's parent there, and setting that takes the caret out of the field.
    if (!caret) return;
    try {
      focused.setSelectionRange(...caret);
    } catch {
      // No caret to set on this input type.
    }
  } else if (range?.anchor.isConnected && range.focus.isConnected) {
    document
      .getSelection()
      ?.setBaseAndExtent(range.anchor, range.anchorOffset, range.focus, range.focusOffset);
  }
};

function PanelSlot({ host, kept }: { host: HTMLElement; kept: MutableRefObject<Kept | null> }) {
  const slotRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const slot = slotRef.current;
    if (!slot) return undefined;
    // Not again into the place it is in: that too takes it out of the document for a moment.
    if (host.parentNode !== slot) slot.appendChild(host);
    const taken = kept.current;
    kept.current = null;
    if (taken) {
      giveBack(taken);
      // A movable panel INSIDE this one that moves in the same step is put into its place after
      // this one (its effect runs later), so what was kept inside it is not in the document
      // yet: given back once the step is done. (The inner panel itself kept nothing: when it
      // was asked, this one's old place had already left the document.)
      // Only that: what was given back above is not set a second time, over what an effect of
      // this same step did since (a list that scrolled to its newest row, a field that took the
      // focus).
      const focusLater = taken.focused !== null && !taken.focused.isConnected;
      const scrolledLater = taken.scrolled.filter(({ element }) => !element.isConnected);
      if (focusLater || scrolledLater.length > 0) {
        const later: Kept = focusLater
          ? { ...taken, scrolled: scrolledLater }
          : { focused: null, caret: null, range: null, scrolled: scrolledLater };
        queueMicrotask(() => giveBack(later));
      }
    }
    // React runs this before it takes the place out of the document: the panel is still in it.
    return () => {
      const taken = keep(host);
      kept.current = taken;
      // A move puts the panel into its other place in this same commit, which takes this back.
      // Still here afterwards, the panel was closed, not moved: its elements are let go.
      queueMicrotask(() => {
        if (kept.current === taken) kept.current = null;
      });
    };
  }, [host, kept]);
  return <div ref={slotRef} className="contents" />;
}

/**
 * A panel that is shown in one of two places and keeps what is typed in it when it moves.
 *
 * The thread's tabs sit above the thread on a narrow window and beside it from 1024px; the open
 * thread itself sits beside the list (split layout) or over it below that width. Drawn at two
 * places of the tree, React built them again at the switch, and a half-edited note or contact
 * field was lost by turning a tablet. Drawn once (`content`), they stay; only their element moves
 * to the `slot` that is on screen — with the focus, the caret and the scroll position, so typing
 * goes on where it was (a keystroke that lands on the page instead is a single-key shortcut).
 * Render `slot` where the panel belongs, `content` once, after both.
 */
export function useMovablePanel(panel: ReactNode): { slot: ReactNode; content: ReactNode } {
  const [host] = useState(() => {
    const element = document.createElement('div');
    // The panel's own box takes part in the place's layout, as if it was drawn there.
    element.className = 'contents';
    return element;
  });
  const kept = useRef<Kept | null>(null);
  return { slot: <PanelSlot host={host} kept={kept} />, content: createPortal(panel, host) };
}
