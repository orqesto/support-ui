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
  open: (request: ReplyTemplateDialogRequest) => void;
  close: () => void;
};

export const useReplyTemplateDialogStore = create<ReplyTemplateDialogState>((set) => ({
  request: null,
  open: (request) => set({ request }),
  close: () => set({ request: null }),
}));
