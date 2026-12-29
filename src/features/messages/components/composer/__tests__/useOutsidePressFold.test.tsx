/** An empty reply box folds on a press on the page, not on a press that closes a dialog. */
import { useRef, useState } from 'react';
import { expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Dialog } from '@/components/ui/Dialog';
import { Drawer } from '@/components/ui/Drawer';
import { useOutsidePressFold } from '../useOutsidePressFold';

const Page = ({ drawer = false }: { drawer?: boolean }) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(true);
  const [dialog, setDialog] = useState(!drawer);
  const [drawerOpen, setDrawerOpen] = useState(drawer);
  const openRef = useRef(true);
  useOutsidePressFold({
    rootRef,
    foldedByThisClickRef: useRef(false),
    openRef,
    draftEmptyRef: useRef(true),
    aiActiveRef: useRef(false),
    setOpen,
    setRestGeneration: () => undefined,
  });
  return (
    <>
      <p>the thread</p>
      <div ref={rootRef}>{open ? 'box open' : 'box folded'}</div>
      <Dialog open={dialog} onOpenChange={setDialog}>
        template
      </Dialog>
      <Drawer open={drawerOpen} onClose={() => setDrawerOpen(false)} title="Customer">
        <p>their orders</p>
      </Drawer>
      {/* As a toast is drawn: outside the page's tree, marked by its library. */}
      <div data-sonner-toast="">
        <span>Saved</span>
      </div>
    </>
  );
};

it('a press on a dialog backdrop closes the dialog and leaves the box open', async () => {
  render(<Page />);
  await userEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
  expect(screen.queryByText('template')).toBeNull();
  expect(screen.getByText('box open')).toBeInTheDocument();
  // CONTROL: the page behind still folds it.
  await userEvent.click(screen.getByText('the thread'));
  expect(screen.getByText('box folded')).toBeInTheDocument();
});

it('nor does a press in a drawer, on its backdrop, or on a toast', async () => {
  render(<Page drawer />);
  await userEvent.click(screen.getByText('their orders'));
  await userEvent.click(screen.getByText('Saved'));
  expect(screen.getByText('box open')).toBeInTheDocument();
  // The backdrop (it has no name: found by its mark) closes the drawer, not the box.
  const backdrop = document.querySelector<HTMLElement>('[data-dialog-layer][aria-hidden]');
  expect(backdrop).not.toBeNull();
  await userEvent.click(backdrop as HTMLElement);
  expect(screen.queryByText('their orders')).toBeNull();
  expect(screen.getByText('box open')).toBeInTheDocument();
  // CONTROL: the page behind still folds it.
  await userEvent.click(screen.getByText('the thread'));
  expect(screen.getByText('box folded')).toBeInTheDocument();
});
