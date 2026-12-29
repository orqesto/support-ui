/** An empty reply box folds on a press on the page, not on a press that closes a dialog. */
import { useRef, useState } from 'react';
import { expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Dialog } from '@/components/ui/Dialog';
import { useOutsidePressFold } from '../useOutsidePressFold';

const Page = () => {
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(true);
  const [dialog, setDialog] = useState(true);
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
