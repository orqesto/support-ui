import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

function PanelSlot({ host }: { host: HTMLElement }) {
  const slotRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    slotRef.current?.appendChild(host);
  }, [host]);
  return <div ref={slotRef} className="contents" />;
}

/**
 * A panel that is shown in one of two places and keeps what is typed in it when it moves.
 *
 * The thread's tabs sit above the thread on a narrow window and beside it from 1024px. Drawn at two
 * places of the tree, React built them again at the switch, and a half-edited note or contact field
 * was lost by turning a tablet. Drawn once (`content`), they stay; only their element moves to the
 * `slot` that is on screen. Render `slot` where the panel belongs, `content` once, after both.
 */
export function useMovablePanel(panel: ReactNode): { slot: ReactNode; content: ReactNode } {
  const [host] = useState(() => {
    const element = document.createElement('div');
    // The panel's own box takes part in the place's layout, as if it was drawn there.
    element.className = 'contents';
    return element;
  });
  return { slot: <PanelSlot host={host} />, content: createPortal(panel, host) };
}
