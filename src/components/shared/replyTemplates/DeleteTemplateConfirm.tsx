import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import type { ReplyTemplate } from '@/services/replyTemplates.service';

/** "Delete this template?" — the same question in Settings and in the Templates menu. */
export const DeleteTemplateConfirm = ({
  template,
  onCancel,
  onConfirm,
}: {
  /** Null = closed. */
  template: ReplyTemplate | null;
  onCancel: () => void;
  onConfirm: (template: ReplyTemplate) => void;
}) => (
  <ConfirmDialog
    open={template !== null}
    onOpenChange={(open) => {
      if (!open) onCancel();
    }}
    onConfirm={() => {
      if (template) onConfirm(template);
    }}
    title={template ? `Delete “${template.name}”?` : ''}
    description="It leaves every Templates menu, for everyone who uses it. Replies and drafts already written from it are not changed."
    confirmText="Delete"
  />
);
