import { Suspense, useEffect } from 'react';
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
  if (request === null) return null;
  return (
    <Suspense fallback={null}>
      <ReplyTemplateDialogs request={request} onClose={close} />
    </Suspense>
  );
};
