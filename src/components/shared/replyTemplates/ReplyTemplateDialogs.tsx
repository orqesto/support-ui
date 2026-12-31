import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { DeleteTemplateConfirm } from './DeleteTemplateConfirm';
import { ReplyTemplateEditorDialog } from './ReplyTemplateEditorDialog';
import { ReplyTemplateViewDialog } from './ReplyTemplateViewDialog';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/Dialog';
import { Spinner } from '@/components/ui/Spinner';
import { getApiErrorMessage } from '@/lib/errorMessages';
import { logger } from '@/lib/logger';
import {
  refreshReplyTemplates,
  replyTemplatesService,
  type ReplyTemplate,
} from '@/services/replyTemplates.service';
import {
  useReplyTemplateDialogStore,
  type ReplyTemplateDialogRequest,
} from '@/stores/replyTemplateDialogStore';

const removeTemplate = async (template: ReplyTemplate) => {
  try {
    await replyTemplatesService.archive(template.id);
    toast.success(`Template “${template.name}” deleted`);
  } catch (err) {
    logger.error('Failed to archive the reply template', err);
    toast.error(getApiErrorMessage(err) ?? 'The template could not be deleted.');
    // Someone else may have deleted it already: the menu asks again either way.
    refreshReplyTemplates();
  }
};

export const TEMPLATE_GONE = 'This template was deleted by someone else.';
export const TEMPLATE_LOCKED = 'You can no longer edit this template.';
export const TEMPLATE_UNREAD = 'We could not read this template just now. Try again.';

/**
 * The form on the template as it is stored NOW. The menu's list may be hours old (it is read when
 * the reply box opens), and saving the form over it would undo a colleague's newer text.
 */
const FreshTemplateEditor = ({ id, onClose }: { id: number; onClose: () => void }) => {
  const [fresh, setFresh] = useState<ReplyTemplate | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    replyTemplatesService
      .list()
      .then((result) => {
        if (!live) return;
        const found = result.unavailable
          ? undefined
          : result.templates.find((row) => row.id === id);
        if (found?.canEdit) {
          setFresh(found);
          return;
        }
        setProblem(found ? TEMPLATE_LOCKED : TEMPLATE_GONE);
        refreshReplyTemplates();
      })
      .catch((err: unknown) => {
        logger.error('Failed to read the reply template', err);
        if (live) setProblem(TEMPLATE_UNREAD);
      });
    return () => {
      live = false;
    };
  }, [id]);

  if (fresh) return <ReplyTemplateEditorDialog template={fresh} onClose={onClose} />;
  return (
    <Dialog open ariaLabel="Edit reply template" onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        {problem ? (
          <Alert variant="warning">{problem}</Alert>
        ) : (
          <div className="flex justify-center py-8">
            <Spinner />
          </div>
        )}
      </DialogContent>
      {problem && (
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      )}
    </Dialog>
  );
};

/** View, edit, create or delete a template, asked for by a reply box's Templates menu. */
const ReplyTemplateDialogs = ({
  request,
  onClose,
}: {
  request: ReplyTemplateDialogRequest;
  onClose: () => void;
}) => {
  const open = useReplyTemplateDialogStore((state) => state.open);
  switch (request.kind) {
    case 'create':
      return <ReplyTemplateEditorDialog template={null} onClose={onClose} />;
    case 'edit':
      return <FreshTemplateEditor id={request.template.id} onClose={onClose} />;
    case 'delete':
      return (
        <DeleteTemplateConfirm
          template={request.template}
          onCancel={onClose}
          onConfirm={(template) => void removeTemplate(template)}
        />
      );
    case 'view':
      return (
        <ReplyTemplateViewDialog
          template={request.template}
          onClose={onClose}
          onEdit={() => open({ kind: 'edit', template: request.template })}
          onInsert={() => {
            onClose();
            request.onInsert(request.template);
          }}
        />
      );
  }
};

export default ReplyTemplateDialogs;
