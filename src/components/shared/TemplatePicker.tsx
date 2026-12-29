import { useEffect, useRef, useState } from 'react';
import { Eye, FileText, Pencil, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Tooltip } from '@/components/ui/Tooltip';
import { Select, type OptionActions } from '@/components/ui/Select';
import { usePermissions } from '@/hooks/usePermissions';
import { logger } from '@/lib/logger';
import {
  onReplyTemplatesChange,
  replyTemplatesService,
  type ReplyTemplate,
} from '@/services/replyTemplates.service';
import {
  useReplyTemplateDialogStore,
  type ReplyTemplateDialogRequest,
} from '@/stores/replyTemplateDialogStore';
import { Permission } from '@/types/roles';

/**
 * The reply templates one reply box may use (`thread` or `ticket`), read once per mount and again
 * after a template is written. `templates` stays null until the server answers, on a backend
 * without templates (404) and on a failed read — in every one of those the box offers no menu. A
 * failed re-read keeps the list it had.
 */
export const useReplyTemplates = (use: 'thread' | 'ticket') => {
  const [templates, setTemplates] = useState<ReplyTemplate[] | null>(null);
  const [reads, setReads] = useState(0);
  useEffect(() => onReplyTemplatesChange(() => setReads((count) => count + 1)), []);
  useEffect(() => {
    let live = true;
    replyTemplatesService
      .list(use)
      .then((result) => {
        if (live) setTemplates(result.unavailable ? null : result.templates);
      })
      .catch((err) => {
        logger.error('Failed to read the reply templates', err);
      });
    return () => {
      live = false;
    };
  }, [use, reads]);
  return templates;
};

type RowActionProps = {
  label: string;
  icon: typeof Eye;
  tabIndex: number;
  onPress: () => void;
};

const RowAction = ({ label, icon: Icon, tabIndex, onPress }: RowActionProps) => (
  <Button
    type="button"
    variant="ghost"
    size="icon"
    aria-label={label}
    title={label}
    tabIndex={tabIndex}
    onClick={onPress}
    className="p-0 w-7 h-7 max-sm:w-9 max-sm:h-9 text-muted-foreground hover:text-foreground"
  >
    <Icon className="w-3.5 h-3.5" aria-hidden />
  </Button>
);

type Props = {
  use: 'thread' | 'ticket';
  /** The picked template — a copy: editing the template later changes nothing inserted. */
  onPick: (template: ReplyTemplate) => void;
  /** The trigger's text. */
  label?: string;
  disabled?: boolean;
  /** Classes for the trigger, so it can match the toolbar it sits in. */
  triggerClassName?: string;
  /** Icon only (a narrow reply toolbar); the label stays for screen readers and on hover. */
  iconOnly?: boolean;
  /**
   * Offer to view, edit, delete and create templates in the menu (owner 2026-12-29): the reply
   * boxes. Off where picking a template does something else than insert it.
   */
  manage?: boolean;
};

/**
 * A "Templates" button opening a searchable list of the templates for this box. Renders nothing
 * while the list is unknown, on a backend without templates, and when there are none to offer and
 * none to create — a menu that opens empty is a dead control. Edit and delete show only on the
 * templates the server says the caller may change (`canEdit`).
 */
export const TemplatePicker = ({
  use,
  onPick,
  label = 'Templates',
  disabled = false,
  triggerClassName,
  iconOnly = false,
  manage = false,
}: Props) => {
  const templates = useReplyTemplates(use);
  const { hasPermission } = usePermissions();
  const canCreate = manage && hasPermission(Permission.MANAGE_REPLY_TEMPLATES);
  const open = useReplyTemplateDialogStore((state) => state.open);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const openDialog = (request: ReplyTemplateDialogRequest) => open(request, triggerRef.current);
  // The view dialog outlives this menu's render: its Insert uses the box as it is by then.
  const pickRef = useRef(onPick);
  pickRef.current = onPick;
  if (!templates || (templates.length === 0 && !canCreate)) return null;
  const byValue = (value: string) => templates.find((row) => String(row.id) === value);

  const rowActions: OptionActions = ({ value }, { close, tabIndex }) => {
    const template = byValue(value);
    if (!template) return null;
    const press = (request: ReplyTemplateDialogRequest) => () => {
      close();
      openDialog(request);
    };
    return (
      <>
        <RowAction
          label={`View ${template.name}`}
          icon={Eye}
          tabIndex={tabIndex}
          onPress={press({
            kind: 'view',
            template,
            onInsert: (picked) => pickRef.current(picked),
          })}
        />
        {template.canEdit && (
          <>
            <RowAction
              label={`Edit ${template.name}`}
              icon={Pencil}
              tabIndex={tabIndex}
              onPress={press({ kind: 'edit', template })}
            />
            <RowAction
              label={`Delete ${template.name}`}
              icon={Trash2}
              tabIndex={tabIndex}
              onPress={press({ kind: 'delete', template })}
            />
          </>
        )}
      </>
    );
  };

  return (
    <Select
      variant="popover"
      aria-label={`${label}: choose a reply template`}
      options={templates.map((template) => ({ value: String(template.id), label: template.name }))}
      value=""
      searchable
      placeholder="Search templates by name…"
      popoverWidth={manage ? 380 : 260}
      optionActions={manage ? rowActions : undefined}
      footer={
        canCreate
          ? (close) => (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="justify-start w-full"
                onClick={() => {
                  close();
                  openDialog({ kind: 'create' });
                }}
              >
                <Plus className="mr-1 w-3.5 h-3.5" aria-hidden />
                New template
              </Button>
            )
          : undefined
      }
      noOptionsMessage={() => (templates.length === 0 ? 'No templates yet.' : 'No matches.')}
      disabled={disabled}
      onChange={(value) => {
        const template = byValue(value);
        if (template) onPick(template);
      }}
      trigger={({ toggle }) => {
        const trigger = (
          <Button
            ref={triggerRef}
            type="button"
            variant="ghost"
            size="sm"
            onClick={toggle}
            disabled={disabled}
            className={triggerClassName}
          >
            <FileText className={iconOnly ? 'w-3 h-3' : 'w-3 h-3 mr-1'} aria-hidden />
            {iconOnly ? <span className="sr-only">{label}</span> : label}
          </Button>
        );
        // Icon only: its name on hover through the design-system tooltip.
        return iconOnly ? (
          <Tooltip content={label} size="sm">
            {trigger}
          </Tooltip>
        ) : (
          trigger
        );
      }}
    />
  );
};
