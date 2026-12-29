import { Suspense, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { lazyWithReload } from '@/lib/lazyWithReload';
import { useReplyTemplateDialogStore } from '@/stores/replyTemplateDialogStore';

/** The dialogs (and the text editor they hold) load the first time one is opened. */
const ReplyTemplateDialogs = lazyWithReload(() => import('./ReplyTemplateDialogs'));

/** Mounted once, in the app layout: draws the template dialog a reply box asked for. */
export const ReplyTemplateDialogHost = () => {
  const request = useReplyTemplateDialogStore((state) => state.request);
  const close = useReplyTemplateDialogStore((state) => state.close);
  // Leaving the app shell (signed out) drops it, or it would open again after the next sign-in.
  useEffect(() => close, [close]);

  // Gone to another page (browser Back) with a template open to read: its reply box is gone, and
  // Insert would do nothing. A form stays — it holds unsaved text and needs no box.
  const { pathname, search } = useLocation();
  useEffect(() => {
    if (useReplyTemplateDialogStore.getState().request?.kind === 'view') close();
  }, [pathname, search, close]);

  // Closed: the focus goes back to the Templates button, unless something took it (Insert puts it
  // in the text). Left on the page body, the next letter typed is a thread shortcut (E, J, K).
  const isOpen = request !== null;
  useEffect(() => {
    if (!isOpen) return undefined;
    return () => {
      const target = useReplyTemplateDialogStore.getState().returnFocusTo;
      window.setTimeout(() => {
        const active = document.activeElement;
        if (active === null || active === document.body) target?.focus({ preventScroll: true });
      }, 0);
    };
  }, [isOpen]);

  if (request === null) return null;
  return (
    <Suspense fallback={null}>
      <ReplyTemplateDialogs request={request} onClose={close} />
    </Suspense>
  );
};
