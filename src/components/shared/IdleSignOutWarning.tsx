import { useEffect, useState, useSyncExternalStore } from 'react';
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

/** The last minute before the automatic sign-out (lib/idleSignOut). Any input closes it. */
export const IdleSignOutWarning = () => {
  const signOutAt = useSyncExternalStore(onSignOutAtChange, signOutAtSnapshot);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (signOutAt === null) return;
    setNow(Date.now());
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [signOutAt]);

  if (signOutAt === null) return null;
  const seconds = Math.min(60, Math.max(0, Math.ceil((signOutAt - now) / 1000)));

  return (
    <Dialog open onOpenChange={noteUserInput} ariaLabel="Are you still there?">
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Are you still there?</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          You will be signed out in {seconds} {seconds === 1 ? 'second' : 'seconds'}. Move the
          mouse, touch the screen or press a key to stay. Text you have typed is kept.
        </p>
        <DialogFooter>
          <Button onClick={noteUserInput}>Stay signed in</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
