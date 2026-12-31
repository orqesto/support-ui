import { useCallback, useEffect, useState } from 'react';
import { Edit2, Plus, Trash2, Upload } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { DeleteTemplateConfirm } from '@/components/shared/replyTemplates/DeleteTemplateConfirm';
import { ReplyTemplateEditorDialog } from '@/components/shared/replyTemplates/ReplyTemplateEditorDialog';
import { useDepartments } from '@/hooks/useDepartments';
import { deriveTeamsEnabled } from '@/hooks/useTeamsEnabled';
import { usePermissions } from '@/hooks/usePermissions';
import { getApiErrorMessage } from '@/lib/errorMessages';
import { logger } from '@/lib/logger';
import { Permission } from '@/types/roles';
import {
  replyTemplatesService,
  TEMPLATE_USE_LABELS,
  type ReplyTemplate,
} from '@/services/replyTemplates.service';
import { ZendeskMacroImportDialog } from './ZendeskMacroImportDialog';

/**
 * Settings › Rules › Reply templates (owner, 2026-10-09; plan `REPLY-TEMPLATES-PLAN-2026-10-09.md`
 * T-1, P1–P4). Everyone who reads messages sees the templates they can use; creating needs
 * MANAGE_REPLY_TEMPLATES, and editing or deleting one needs the server's `canEdit` for it (the
 * permission AND, for a department's template, membership).
 */

export const ReplyTemplatesSettings = () => {
  const { hasPermission } = usePermissions();
  const canCreate = hasPermission(Permission.MANAGE_REPLY_TEMPLATES);
  const { data: departments = [], teamsEnabled: teamsMode } = useDepartments();
  // Teams off: no team chip.
  const teamsEnabled = deriveTeamsEnabled(teamsMode, departments);

  const [state, setState] = useState<'loading' | 'ready' | 'failed' | 'unavailable'>('loading');
  const [templates, setTemplates] = useState<ReplyTemplate[]>([]);
  /** The form: `template: null` = a new one. */
  const [editing, setEditing] = useState<{ template: ReplyTemplate | null } | null>(null);
  const [toDelete, setToDelete] = useState<ReplyTemplate | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const result = await replyTemplatesService.list();
      if (result.unavailable) {
        setState('unavailable');
        return;
      }
      setTemplates(result.templates);
      setState('ready');
    } catch (err) {
      logger.error('Failed to read the reply templates', err);
      setState('failed');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const departmentName = (id: number | null) =>
    id === null
      ? 'Whole workspace'
      : (departments.find((dept) => dept.id === id)?.name ?? `Team #${id}`);

  const remove = async (template: ReplyTemplate) => {
    setError(null);
    try {
      await replyTemplatesService.archive(template.id);
      await load();
    } catch (err) {
      logger.error('Failed to archive the reply template', err);
      setError(getApiErrorMessage(err) ?? 'The template could not be deleted.');
    }
  };

  if (state === 'loading') {
    return (
      <div className="flex justify-center py-8">
        <Spinner />
      </div>
    );
  }
  if (state === 'unavailable') {
    return (
      <p className="text-sm text-muted-foreground">
        Reply templates are not available on this server yet.
      </p>
    );
  }
  if (state === 'failed') {
    return (
      <p className="text-sm text-destructive">
        We could not read the reply templates just now. Reload the page to try again.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-display text-lg font-semibold">Reply templates</h3>
          <p className="text-sm text-muted-foreground">
            Saved replies agents insert from the Templates menu of a thread’s reply box, or turn
            into one draft per customer on a ticket. A team’s templates are listed only to its
            members.
          </p>
        </div>
        {canCreate && (
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => setImportOpen(true)}>
              <Upload className="mr-1 w-4 h-4" aria-hidden />
              Import from Zendesk
            </Button>
            <Button size="sm" onClick={() => setEditing({ template: null })}>
              <Plus className="mr-1 w-4 h-4" aria-hidden />
              New template
            </Button>
          </div>
        )}
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}

      {templates.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {canCreate
            ? 'No templates yet — create the first one.'
            : 'No templates yet. An admin or moderator can create them.'}
        </p>
      ) : (
        <ul className="space-y-2" aria-label="Reply templates">
          {templates.map((template) => (
            <li
              key={template.id}
              className="flex flex-wrap items-center gap-2 p-3 rounded-lg border border-border"
            >
              <span className="text-sm font-medium flex-1 min-w-0 truncate">{template.name}</span>
              <Badge variant="secondary">{TEMPLATE_USE_LABELS[template.use]}</Badge>
              {teamsEnabled && (
                <Badge variant="secondary">{departmentName(template.departmentId)}</Badge>
              )}
              {template.attachments.length > 0 && (
                <Badge variant="secondary">
                  {template.attachments.length}{' '}
                  {template.attachments.length === 1 ? 'file' : 'files'}
                </Badge>
              )}
              {template.canEdit && (
                <>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setEditing({ template })}
                    aria-label={`Edit ${template.name}`}
                  >
                    <Edit2 className="w-4 h-4" aria-hidden />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setToDelete(template)}
                    aria-label={`Delete ${template.name}`}
                  >
                    <Trash2 className="w-4 h-4" aria-hidden />
                  </Button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <ReplyTemplateEditorDialog
          key={editing.template?.id ?? 'new'}
          template={editing.template}
          onClose={() => setEditing(null)}
          onSaved={() => void load()}
        />
      )}

      <DeleteTemplateConfirm
        template={toDelete}
        onCancel={() => setToDelete(null)}
        onConfirm={(template) => void remove(template)}
      />

      <ZendeskMacroImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        existingNames={templates.map((template) => template.name)}
        onImported={() => void load()}
      />
    </div>
  );
};
