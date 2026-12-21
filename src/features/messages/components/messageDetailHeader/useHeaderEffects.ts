import { useEffect, useRef } from 'react';
import type React from 'react';
import { subscribeToEvent, unsubscribeFromEvent } from '@/lib/socketManager';
import { toast } from '@/lib/toast';
import { useAuthStore } from '@/stores/authStore';
import type { Message } from '@/types';
import { reanalyseAskedHere } from '../../stores/reanalyseRunStore';
import type { useHeaderFocusReturn } from '../useHeaderFocusReturn';

/** Why a queued re-analysis ended without a result (`conversation:ai_reanalysis` failed `message`). */
const FAILED_WORDS: Record<string, string> = {
  not_a_conversation: 'Reanalyse did not run: this thread is no longer available.',
  in_spam: 'Reanalyse did not run: this thread is in the spam lane.',
  no_inbound: 'Reanalyse did not run: the thread has no incoming message to analyse.',
  not_queued: 'Reanalyse did not run: it could not be queued. Try again.',
};

/**
 * The "Reanalysing" badge's live state: re-read from the message on a thread switch, then owned by
 * the `conversation:ai_reanalysis` WS event.
 */
export function useAiReanalysisSync({
  message,
  onRefresh,
  setAiReanalysisInFlight,
}: {
  message: Message;
  onRefresh?: () => void;
  setAiReanalysisInFlight: React.Dispatch<React.SetStateAction<boolean>>;
}): void {
  // Sync the in-flight badge from the message prop ONLY on conv change. We used
  // to also depend on `message.metadata` so navigating away+back would re-read
  // the latest value, but that introduced a race: WS 'pending' sets local
  // state=true; parent re-renders (new metadata object reference, same content
  // because the BE flag hadn't surfaced yet); effect overwrites local state
  // back to false. Now we only re-init on actual conv switch — the WS event
  // owns the local state otherwise.
  useEffect(() => {
    setAiReanalysisInFlight(
      !!(message.metadata as Record<string, unknown> | undefined)?.aiReanalysisInFlight
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [message.id]);

  // Stash onRefresh in a ref so the WS subscription effect doesn't re-register
  // every time the parent passes a fresh callback identity (common when the
  // parent doesn't useCallback).
  const onRefreshRef = useRef(onRefresh);
  useEffect(() => {
    onRefreshRef.current = onRefresh;
  }, [onRefresh]);

  // Subscribe to the org-scoped `conversation:ai_reanalysis` WS event so the
  // badge flips live during the worker's run. Emitted by both the trigger
  // (`state: 'pending'`) and the processor (`state: 'complete' | 'failed'`).
  // On terminal states, refresh the message so the new metadata.analysis lands.
  useEffect(() => {
    const handler = (data: unknown) => {
      const ev = data as {
        conversationId?: number;
        state?: 'pending' | 'complete' | 'failed';
        message?: string;
        trigger?: string;
        /** Who asked (a person's Reanalyse); absent from an older backend. */
        actorUserId?: number;
      };
      if (ev.conversationId !== message.id) return;
      if (ev.state === 'pending') {
        setAiReanalysisInFlight(true);
        return;
      }
      if (ev.state === 'complete' || ev.state === 'failed') {
        // Every run that ends (complete or failed, any trigger) ends the in-flight badge; a failed
        // one's `message` says why.
        setAiReanalysisInFlight(false);
        // ⛔ Said only where it was asked for: the event reaches every agent in the workspace. Not
        // for the automatic re-analysis after a customer's reply (`not_queued` is sent for every
        // trigger), only for a person's Reanalyse (`manual`) of a thread this tab asked for, and
        // not when the event names another person as the one who asked (a colleague's run of the
        // same thread). An older backend names nobody: then this tab's own record decides alone.
        const askedBySomeoneElse =
          typeof ev.actorUserId === 'number' && ev.actorUserId !== useAuthStore.getState().user?.id;
        if (
          ev.state === 'failed' &&
          ev.trigger === 'manual' &&
          ev.message &&
          FAILED_WORDS[ev.message] &&
          !askedBySomeoneElse &&
          reanalyseAskedHere(message.id)
        )
          toast.warning(FAILED_WORDS[ev.message]);
        onRefreshRef.current?.();
      }
    };
    subscribeToEvent('conversation:ai_reanalysis', handler);
    return () => unsubscribeFromEvent('conversation:ai_reanalysis', handler);
  }, [message.id, setAiReanalysisInFlight]);
}

/** Focus return after the More menu closes, and Esc for the More menu and the label picker. */
export function useMoreMenuDismissal({
  moreOpen,
  setMoreOpen,
  showLabelPicker,
  setShowLabelPicker,
  setFocusReturn,
}: {
  moreOpen: boolean;
  setMoreOpen: React.Dispatch<React.SetStateAction<boolean>>;
  showLabelPicker: boolean;
  setShowLabelPicker: React.Dispatch<React.SetStateAction<boolean>>;
  setFocusReturn: ReturnType<typeof useHeaderFocusReturn>['setFocusReturn'];
}): void {
  // The More menu closing (an item, Esc, its scrim, More itself) hands focus back to More — or
  // to the chip a picker opened from it returns to, once that picker closes (focusReturn).
  const moreWasOpen = useRef(false);
  useEffect(() => {
    if (moreWasOpen.current && !moreOpen) setFocusReturn((current) => current ?? 'more');
    // Opening More supersedes a popover's pending return (a press on More closed it).
    else if (moreOpen) setFocusReturn(null);
    moreWasOpen.current = moreOpen;
  }, [moreOpen, setFocusReturn]);

  // Esc closes the open popover (ACTIONS menu or label picker) and only it — their roles keep
  // the rail's own Esc out (detailShortcuts.ts dialogIsOpen). Listened on the document, so it
  // also works from the label search box, where the rail's shortcuts are off.
  useEffect(() => {
    if (!moreOpen && !showLabelPicker) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setMoreOpen(false);
      setShowLabelPicker(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [moreOpen, showLabelPicker, setMoreOpen, setShowLabelPicker]);
}
