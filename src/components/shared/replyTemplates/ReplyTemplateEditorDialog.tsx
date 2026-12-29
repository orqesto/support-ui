import { useRef, useState } from 'react';
import { Paperclip, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog';
import { Input } from '@/components/ui/Input';
import { Label } from '@/components/ui/Label';
import { Select } from '@/components/ui/Select';
import { InsertFieldMenu } from '@/components/shared/InsertFieldMenu';
import RichTextEditor, { type RichTextEditorHandle } from '@/components/shared/LazyRichTextEditor';
import { useDepartments } from '@/hooks/useDepartments';
import { usePermissions } from '@/hooks/usePermissions';
import { deriveTeamsEnabled } from '@/hooks/useTeamsEnabled';
import { getApiErrorMessage, getErrorStatus } from '@/lib/errorMessages';
import { logger } from '@/lib/logger';
import { isBlankRichText } from '@/lib/stripHtml';
import {
  MAX_TEMPLATE_FILES,
  MAX_TEMPLATE_NAME,
  replyTemplatesService,
  TEMPLATE_USE_LABELS,
  TEMPLATE_USES,
  type ReplyTemplate,
  type ReplyTemplateAttachment,
  type TemplateUse,
} from '@/services/replyTemplates.service';
import { useAuthStore } from '@/stores/authStore';

const WHOLE_WORKSPACE = '';

type Form = {
  name: string;
  body: string;
  use: TemplateUse;
  departmentId: string;
  kept: ReplyTemplateAttachment[];
  removed: number[];
  added: File[];
};

const formOf = (template: ReplyTemplate | null): Form => ({
  name: template?.name ?? '',
  body: template?.body ?? '',
  use: template?.use ?? 'both',
  departmentId:
    template === null || template.departmentId === null
      ? WHOLE_WORKSPACE
      : String(template.departmentId),
  kept: template?.attachments ?? [],
  removed: [],
  added: [],
});

/**
 * The one form that writes a reply template: a new one (`template: null`) or the one given. Shown
 * in Settings and from the Templates menu of a reply box. Mount it to open it; the caller checks
 * the right to create, or the server's `canEdit`.
 */
export const ReplyTemplateEditorDialog = ({
  template,
  onClose,
  onSaved,
}: {
  template: ReplyTemplate | null;
  onClose: () => void;
  /** After the server stored it, before the dialog closes. */
  onSaved?: () => void;
}) => {
  const { isOrgAdmin } = usePermissions();
  const myDepartmentIds = useAuthStore((state) => state.user?.departmentIds);
  const { data: departments = [], teamsEnabled: teamsMode } = useDepartments();
  // Teams off: no team field; a new template is for the whole workspace.
  const teamsEnabled = deriveTeamsEnabled(teamsMode, departments);
  const [form, setForm] = useState<Form>(() => formOf(template));
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const bodyEditorRef = useRef<RichTextEditorHandle>(null);

  // A non-admin may file a template only under the whole workspace or their own departments.
  const ownDepartments = isOrgAdmin
    ? departments
    : departments.filter((dept) => (myDepartmentIds ?? []).includes(dept.id));
  const departmentOptions = [
    { value: WHOLE_WORKSPACE, label: 'Whole workspace' },
    ...ownDepartments.map((dept) => ({ value: String(dept.id), label: dept.name })),
  ];
  // The template being edited keeps its department on the list even if it is not one of mine.
  if (form.departmentId && !departmentOptions.some((opt) => opt.value === form.departmentId)) {
    const dept = departments.find((row) => String(row.id) === form.departmentId);
    departmentOptions.push({
      value: form.departmentId,
      label: dept?.name ?? `Team #${form.departmentId}`,
    });
  }

  const fileCount = form.kept.length + form.added.length;
  const nameError =
    form.name.trim().length > MAX_TEMPLATE_NAME
      ? `At most ${MAX_TEMPLATE_NAME} characters.`
      : undefined;
  const canSave = form.name.trim().length > 0 && !nameError && !isBlankRichText(form.body);

  const save = async () => {
    if (!canSave || saving) return;
    setSaving(true);
    setFormError(null);
    const input = {
      name: form.name.trim(),
      body: form.body,
      use: form.use,
      departmentId: form.departmentId === WHOLE_WORKSPACE ? null : Number(form.departmentId),
    };
    try {
      if (template === null) await replyTemplatesService.create(input, form.added);
      else await replyTemplatesService.update(template.id, input, form.removed, form.added);
    } catch (err) {
      logger.error('Failed to save the reply template', err);
      setFormError(
        getErrorStatus(err) === 409
          ? 'A template with this name already exists.'
          : (getApiErrorMessage(err) ?? 'The template could not be saved.')
      );
      setSaving(false);
      return;
    }
    onSaved?.();
    onClose();
  };

  return (
    <Dialog
      open
      // A stray click beside the form must not throw away a long text; Escape and Cancel close it.
      dismissOnOverlayClick={false}
      ariaLabel={template === null ? 'New reply template' : 'Edit reply template'}
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
    >
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {template === null ? 'New reply template' : 'Edit reply template'}
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <Input
            label="Name"
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
            error={nameError}
            placeholder="e.g. Refund approved"
          />
          <Select
            label="Use in"
            aria-label="Use in"
            options={TEMPLATE_USES.map((use) => ({
              value: use,
              label: TEMPLATE_USE_LABELS[use],
            }))}
            value={form.use}
            onChange={(value) => setForm({ ...form, use: value as TemplateUse })}
          />
          {teamsEnabled && (
            <Select
              label="Team"
              aria-label="Team"
              options={departmentOptions}
              value={form.departmentId}
              onChange={(value) => setForm({ ...form, departmentId: value })}
              hint="A team’s template is listed only to that team’s members."
            />
          )}
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <Label>Text</Label>
              <InsertFieldMenu
                editor={bodyEditorRef}
                disabled={saving}
                ticketIdHint="The ticket’s number — in a thread reply, only when it is on a ticket"
              />
            </div>
            <RichTextEditor
              ref={bodyEditorRef}
              content={form.body}
              onChange={(html) => setForm((prev) => ({ ...prev, body: html }))}
              placeholder="The reply…"
              minHeight="140px"
              initiallyHidden={false}
              editable={!saving}
            />
          </div>
          <div className="space-y-1">
            <Label>Files</Label>
            {fileCount > 0 && (
              <ul className="space-y-1">
                {form.kept.map((file) => (
                  <li
                    key={`kept-${file.id}`}
                    className="flex items-center justify-between gap-2 px-3 py-1.5 text-sm rounded-md bg-muted"
                  >
                    <span className="truncate">
                      <Paperclip className="inline w-3.5 h-3.5 mr-1 -mt-0.5" aria-hidden />
                      {file.filename}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() =>
                        setForm({
                          ...form,
                          kept: form.kept.filter((row) => row.id !== file.id),
                          removed: [...form.removed, file.id],
                        })
                      }
                      className="p-0 w-auto h-auto"
                      aria-label={`Remove ${file.filename}`}
                    >
                      <X className="w-3.5 h-3.5" />
                    </Button>
                  </li>
                ))}
                {form.added.map((file, index) => (
                  <li
                    key={`added-${file.name}-${file.size}-${file.lastModified}`}
                    className="flex items-center justify-between gap-2 px-3 py-1.5 text-sm rounded-md bg-muted"
                  >
                    <span className="truncate">
                      <Paperclip className="inline w-3.5 h-3.5 mr-1 -mt-0.5" aria-hidden />
                      {file.name}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() =>
                        setForm({
                          ...form,
                          added: form.added.filter((_, idx) => idx !== index),
                        })
                      }
                      className="p-0 w-auto h-auto"
                      aria-label={`Remove ${file.name}`}
                    >
                      <X className="w-3.5 h-3.5" />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              aria-label="Add files to the template"
              onChange={(event) => {
                const picked = Array.from(event.target.files ?? []);
                // The server takes at most MAX_TEMPLATE_FILES per template.
                setForm((prev) => ({
                  ...prev,
                  added: [...prev.added, ...picked].slice(
                    0,
                    Math.max(0, MAX_TEMPLATE_FILES - prev.kept.length)
                  ),
                }));
                event.target.value = '';
              }}
            />
            <Button
              size="sm"
              variant="outline"
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={saving || fileCount >= MAX_TEMPLATE_FILES}
            >
              <Paperclip className="w-4 h-4 mr-1" aria-hidden />
              Add files
            </Button>
          </div>
          {formError && <p className="text-sm text-destructive">{formError}</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={() => void save()} isLoading={saving} disabled={saving || !canSave}>
            Save template
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
