import { create } from 'zustand';
import type { ReplyTemplate } from '@/services/replyTemplates.service';

/** What the Templates menu of a reply box asked for. */
export type ReplyTemplateDialogRequest =
  | { kind: 'view'; template: ReplyTemplate; onInsert: (template: ReplyTemplate) => void }
  | { kind: 'edit'; template: ReplyTemplate }
  | { kind: 'create' }
  | { kind: 'delete'; template: ReplyTemplate };

/**
 * The template dialog opened from a reply box. It lives in the app layout
 * (`ReplyTemplateDialogHost`), not in the box: React hands a dialog's events to the component that
 * rendered it, so a file dropped on a template form inside the box was attached to the reply — and
 * a box that folds or closes would take a half-written template with it.
 */
type ReplyTemplateDialogState = {
  request: ReplyTemplateDialogRequest | null;
  /** The Templates button it was opened from: gets the focus back when the dialog closes. */
  returnFocusTo: HTMLElement | null;
  /** `returnFocusTo` omitted: kept, for a dialog opened from another (view → edit). */
  open: (request: ReplyTemplateDialogRequest, returnFocusTo?: HTMLElement | null) => void;
  close: () => void;
};

export const useReplyTemplateDialogStore = create<ReplyTemplateDialogState>((set) => ({
  request: null,
  returnFocusTo: null,
  open: (request, returnFocusTo) =>
    set(returnFocusTo === undefined ? { request } : { request, returnFocusTo }),
  close: () => set({ request: null }),
}));
