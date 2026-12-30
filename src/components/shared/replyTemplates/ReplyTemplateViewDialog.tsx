import { Paperclip } from 'lucide-react';
import RichTextEditor from '@/components/shared/LazyRichTextEditor';
import { Button } from '@/components/ui/Button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog';
import type { ReplyTemplate } from '@/services/replyTemplates.service';

/** A template's full text and files, before it is put in a reply. */
export const ReplyTemplateViewDialog = ({
  template,
  onClose,
  onEdit,
  onInsert,
}: {
  template: ReplyTemplate;
  onClose: () => void;
  onEdit: () => void;
  onInsert: () => void;
}) => (
  <Dialog
    open
    ariaLabel={`Template: ${template.name}`}
    onOpenChange={(open) => {
      if (!open) onClose();
    }}
  >
    <DialogContent className="space-y-3 max-w-2xl">
      <DialogHeader>
        <DialogTitle className="min-w-0 break-words">{template.name}</DialogTitle>
      </DialogHeader>
      <RichTextEditor
        content={template.body}
        onChange={() => undefined}
        editable={false}
        // The whole text at once: by default the editor starts as a one-line preview.
        initiallyHidden={false}
        minHeight="80px"
      />
      {template.attachments.length > 0 && (
        <ul className="space-y-1" aria-label="Files">
          {template.attachments.map((file) => (
            <li key={file.id} className="px-3 py-1.5 text-sm truncate rounded-md bg-muted">
              <Paperclip className="inline w-3.5 h-3.5 mr-1 -mt-0.5" aria-hidden />
              {file.filename}
            </li>
          ))}
        </ul>
      )}
    </DialogContent>
    <DialogFooter>
      <Button variant="outline" onClick={onClose}>
        Close
      </Button>
      {template.canEdit && (
        <Button variant="outline" onClick={onEdit}>
          Edit
        </Button>
      )}
      <Button onClick={onInsert}>Insert</Button>
    </DialogFooter>
  </Dialog>
);
