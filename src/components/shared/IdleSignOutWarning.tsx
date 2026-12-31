import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/Button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog';
import { onSignOutAtChange, signOutAtSnapshot } from '@/lib/idleSignOut';
import { noteUserInput } from '@/lib/userIdle';

/**
 * The dialog stays this long after the answer. A tap is several events: the first one answers, and
 * without the dialog the last one (the click) would press whatever is under the finger.
 */
const CLOSE_AFTER_MS = 400;

const secondsUntil = (moment: number): number =>
  Math.min(60, Math.max(0, Math.ceil((moment - Date.now()) / 1000)));

/** The last minute before the automatic sign-out (lib/idleSignOut). Any input closes it. */
export const IdleSignOutWarning = () => {
  const signOutAt = useSyncExternalStore(onSignOutAtChange, signOutAtSnapshot);
  const [open, setOpen] = useState(false);
  const [seconds, setSeconds] = useState(60);
  /** Where the person was: they go on typing there. */
  const returnTo = useRef<Element | null>(null);

  useEffect(() => {
    if (signOutAt === null) {
      const close = setTimeout(() => setOpen(false), CLOSE_AFTER_MS);
      return () => clearTimeout(close);
    }
    setOpen((was) => {
      if (!was) returnTo.current = document.activeElement;
      return true;
    });
    setSeconds(secondsUntil(signOutAt));
    const tick = setInterval(() => setSeconds(secondsUntil(signOutAt)), 1000);
    return () => clearInterval(tick);
  }, [signOutAt]);

  useEffect(() => {
    if (open) return;
    const target = returnTo.current;
    returnTo.current = null;
    const lost = document.activeElement === null || document.activeElement === document.body;
    if (lost && target instanceof HTMLElement && target.isConnected) target.focus();
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={() => noteUserInput()} ariaLabel="Are you still there?">
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Are you still there?</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          You will be signed out in {seconds} {seconds === 1 ? 'second' : 'seconds'}. Move the
          mouse, touch the screen or press a key to stay. Unsent replies, notes and new tickets are
          kept; other forms you have open are not.
        </p>
        <DialogFooter>
          <Button onClick={() => noteUserInput()}>Stay signed in</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
