import { safeCssColor } from '@/lib/utils';
import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Building2, X, Plus, Sparkles } from 'lucide-react';
import { AssignmentSelect } from '@/components/admin/AssignmentSelect';
import { WhyParked } from '@/features/messages/components/WhyParked';
import { Select } from '@/components/ui/Select';
import { Tooltip } from '@/components/ui/Tooltip';
import { autoRoutedReasonLabel, autoRoutedTooltip } from './aiFlagCopy';
import { labelPickerEmptyText, type LabelsStatus } from '@/components/shared/labelPickerText';
import {
  canCreateLabelFor,
  inheritedLabelText,
  labelPickerOptions,
} from '@/components/shared/labelScope';
import { Button } from '@/components/ui/Button';
import { useDepartmentById, useDepartments } from '@/hooks/useDepartments';
import { useTeamsEnabled } from '@/hooks/useTeamsEnabled';
import { usePermissions } from '@/hooks/usePermissions';
import { messageService } from '@/services/message.service';
import { showRouteLearningNote } from '@/lib/routingCopy';
import { useAuthStore } from '@/stores/authStore';
import { Permission } from '@/types/roles';
import type { Message, Category } from '@/types';
import type { Label } from '@/services/settings.service';
import { logger } from '@/lib/logger';
import { LABEL } from './messageDetailConstants';
import { tintedChip } from '@/lib/userColor';
import { NOTIFICATION_COUNTS_KEY } from '@/hooks/useNotificationCounts';
import { useGuardAction } from '../presence/writingGuardContext';

/** The label picker's drawn width — the ONE number its on-screen clamp also uses. */
const LABEL_PICKER_WIDTH_PX = 200;

type Props = {
  /**
   * 'rows' — stacked label/value rows for the full page's sidebar (v3); 'card' — the phone's
   * sender Details card (v4 mobile `.mrow`: 84px label, value on the right, a hairline between
   * rows, 40px tall); default inline row.
   */
  layout?: 'inline' | 'rows' | 'card';
  message: Message;
  categories: Category[];
  messageLabels: Label[];
  allLabels: Label[];
  /** Whether `allLabels` is fetched yet — the picker must not say "No labels yet" while loading. */
  labelsStatus?: LabelsStatus;
  /** Fetch the labels again (called when the picker opens after a failed load). */
  onRetryLabels?: () => void;
  hasManageLabels: boolean;
  showLabelPicker: boolean;
  updatingCategory: boolean;
  onAssign?: () => void;
  onSetCategory: (categoryId: number | null) => void;
  onToggleLabel: (label: Label) => void;
  onToggleLabelPicker: () => void;
  onCloseLabelPicker: () => void;
  /** Optional inline-create handler. When omitted, the "Create" affordance is
   * hidden (e.g. for users without manage-label permission). Parent owns the
   * service call so it can also update allLabels + close the picker. */
  onCreateLabel?: (name: string) => void | Promise<void>;
  /** Refetch trigger so the parent picks up the new departmentId after re-routing. */
  onDepartmentChange?: () => void;
};

export function HeaderMetaStrip({
  layout = 'inline',
  message,
  categories,
  messageLabels,
  allLabels,
  labelsStatus = 'ready',
  onRetryLabels,
  hasManageLabels,
  showLabelPicker,
  updatingCategory,
  onAssign,
  onSetCategory,
  onToggleLabel,
  onToggleLabelPicker,
  onCloseLabelPicker,
  onCreateLabel,
  onDepartmentChange,
}: Props) {
  const rows = layout === 'rows';
  const card = layout === 'card';
  // The label column: 62px in the sidebar, 84px (pushing the value right) in the phone card.
  const labelWidth = rows ? 'w-[62px]' : card ? 'w-[84px] mr-auto' : '';
  const labelBtnRef = useRef<HTMLButtonElement>(null);
  // Only labels the picker lists can come back from it, so only they take part in the diff.
  const listedAssignedIds = messageLabels
    .filter((assigned) => allLabels.some((label) => label.id === assigned.id))
    .map((assigned) => String(assigned.id));
  // Inline create needs BOTH the permission and a handler — `hasManageLabels` alone
  // would render a picker whose only useful action is absent.
  const canCreateLabel = hasManageLabels && !!onCreateLabel;
  const showLabelRow = allLabels.length > 0 || messageLabels.length > 0 || canCreateLabel;
  const primaryDept = useDepartmentById(message.departmentId ?? null);
  const needsRouting = message.status === 'needs_routing';
  const { data: allDepts = [] } = useDepartments();
  // Teams off: no team row (a thread still parked in Needs routing keeps it, so it can be routed).
  const teamsEnabled = useTeamsEnabled();
  const { hasPermission, isOrgAdmin } = usePermissions();
  const currentUser = useAuthStore((state) => state.user);
  // MANAGE_MESSAGES is the matching gate on the BE manualRouteMessage endpoint —
  // re-routing a conversation is a message operation, not a ticket operation.
  const canRoute = hasPermission(Permission.MANAGE_MESSAGES);
  const [editingDept, setEditingDept] = useState(false);
  const [savingDept, setSavingDept] = useState(false);

  // Only offer depts the user can actually route to. The BE bypass-list mirrors
  // here so the picker matches what'd actually be accepted:
  //   - global admins → all depts (BE bypass)
  //   - org_admins   → all depts (BE bypass; org_admin has org-wide authority)
  //   - everyone else → only depts they're a member of
  const isGlobalAdmin = currentUser?.role === 'admin';
  const canRouteAnyDept = isGlobalAdmin || isOrgAdmin;
  // "Create …" only where it can succeed (canCreateLabelFor): the new label is this thread's
  // team's — workspace-wide on a thread still waiting for one (useHeaderLabels) — and the server
  // lets a non-admin create only a label for a team they belong to.
  const canCreateHere =
    !!onCreateLabel &&
    canCreateLabelFor(needsRouting ? null : (message.departmentId ?? null), {
      isOrgAdmin,
      teamIds: currentUser?.departmentIds,
    });
  const userDeptIds = new Set(currentUser?.departmentIds ?? []);
  const activeDeptOptions = allDepts
    .filter((dept) => dept.active && (canRouteAnyDept || userDeptIds.has(dept.id)))
    .map((dept) => ({ value: String(dept.id), label: dept.name }));

  const queryClient = useQueryClient();
  const guard = useGuardAction();

  const handleDeptChange = (value: string) => {
    const nextId = Number(value);
    // For a needs_routing message the departmentId is only the first-active PLACEHOLDER (the
    // column is NOT NULL), so routing it to that same department is a real triage; an active
    // thread's same department is a no-op. Every real route is learning evidence on the backend.
    const sameDeptNoop = !needsRouting && nextId === message.departmentId;
    if (!Number.isFinite(nextId) || sameDeptNoop) {
      setEditingDept(false);
      return;
    }
    // Thread presence: ask first while a colleague writes a reply here (spec §5.5).
    guard(
      'move',
      () => void routeTo(nextId),
      () => setEditingDept(false)
    );
  };

  const routeTo = async (nextId: number) => {
    setSavingDept(true);
    try {
      // `learn` is never sent (routing-proposals spec §4.2): every route is learning evidence.
      showRouteLearningNote(await messageService.manualRoute(message.id, nextId));
      // Routing a needs_routing message removes it from the queue — refresh the
      // sidebar badge immediately instead of waiting for the 60s poll.
      void queryClient.invalidateQueries({ queryKey: NOTIFICATION_COUNTS_KEY });
      onDepartmentChange?.();
    } catch (err) {
      logger.error('Failed to change department:', err);
    } finally {
      setSavingDept(false);
      setEditingDept(false);
    }
  };

  // Assign the conversation directly via the `conv_<id>` form — the same key the
  // message list and Kanban cards emit and that the backend fully supports.
  // The old `subj::<subject>::<sender>` key produced only 3 segments, but the
  // assignment API's subj:: parser expects the 4-segment participant form and
  // 500s on anything else (assignmentService.assignThreadToUser).
  const threadItemId = `conv_${message.id}`;

  return (
    // v3 meta row: Dept / Assigned / Category as compact values, labels inline — one wrapping
    // row instead of three large selects and a separate Labels line.
    <div
      data-testid={card ? 'meta-card-rows' : undefined}
      className={
        rows
          ? 'flex flex-col items-stretch gap-1.5 px-[13px] py-[11px] bg-raised border-b border-border [&>div]:gap-2'
          : card
            ? 'flex flex-col items-stretch pl-3 text-[13.5px] [&>div]:justify-end [&>div]:gap-3 [&>div]:min-h-10 [&>div]:py-1 [&>div]:pr-3 [&>div]:border-b [&>div]:border-hair [&>div:last-child]:border-b-0'
            : 'flex flex-wrap items-center gap-x-[9px] gap-y-1.5 px-3.5 pb-2.5'
      }
    >
      {/* Team (resolved by smart routing; admins can re-route inline) */}
      {(teamsEnabled || needsRouting) && (
        <div className="flex items-center gap-2 min-w-0">
          <span className={`flex-shrink-0 ${LABEL} text-muted-foreground ${labelWidth}`}>Team</span>
          {editingDept && canRoute ? (
            <div className="flex items-center gap-2">
              <Select
                // needs_routing carries a placeholder departmentId; leave the picker
                // UNSET so choosing any dept (incl. the placeholder) is a real change
                // that fires onChange. Active convs keep their current dept selected.
                value={needsRouting ? '' : message.departmentId ? String(message.departmentId) : ''}
                onChange={(value) => void handleDeptChange(value)}
                options={activeDeptOptions}
                disabled={savingDept}
                size="sm"
                aria-label="Team"
                autoFocus
                onBlur={() => setEditingDept(false)}
                className="min-w-[140px]"
              />
            </div>
          ) : (
            <Button
              type="button"
              variant="ghost"
              disabled={!canRoute}
              onClick={() => canRoute && setEditingDept(true)}
              title={
                canRoute
                  ? 'Click to change team'
                  : 'You need ticket management permission to re-route'
              }
              // A v3 value like Assigned/Category beside it; the department's own colour stays
              // on the icon. Needs routing keeps its state tone — it is a condition, not a value.
              // v3 `.val`: one line, never wraps. It must not SHRINK either: the why-parked text beside
              // it would squeeze it to its icon. max-w-full still ellipsizes a very long name.
              className={`inline-flex flex-shrink-0 gap-1 items-center ${card ? 'h-9 text-[13.5px]' : 'h-[23px] text-[11.5px]'} max-w-full px-2 rounded-md border font-normal whitespace-nowrap overflow-hidden ${
                canRoute ? 'cursor-pointer hover:border-border-strong' : 'cursor-default'
              } ${needsRouting ? 'bg-warning-muted text-warning border-warning-line' : 'bg-card text-foreground border-border'}`}
            >
              {needsRouting ? (
                <>
                  <AlertTriangle className="flex-shrink-0 w-3 h-3" />
                  <span className="truncate">Needs routing</span>
                </>
              ) : primaryDept ? (
                <>
                  <Building2
                    className="flex-shrink-0 w-3 h-3"
                    style={
                      primaryDept.color ? { color: safeCssColor(primaryDept.color) } : undefined
                    }
                  />
                  <span className="truncate">{primaryDept.name}</span>
                </>
              ) : (
                <span className="text-muted-foreground">—</span>
              )}
            </Button>
          )}
          {needsRouting && <WhyParked conversationId={message.id} asIcon={!rows && !card} />}
        </div>
      )}

      {/* Assignee */}
      <div className="flex items-center gap-2 min-w-0">
        <span className={`flex-shrink-0 ${LABEL} text-muted-foreground ${labelWidth}`}>
          Assigned
        </span>
        <AssignmentSelect
          type="thread"
          itemId={threadItemId}
          currentAssigneeId={message.assigneeId}
          currentAssigneeName={message.assigneeName}
          departmentId={message.departmentId ?? null}
          onAssign={onAssign}
          beforeChange={(run) => guard('assign', run)}
          variant="value"
          mobileSheet={card}
        />
        {/* WHY the router picked this person — only when it did (`autoRoutedReason`) and someone
            is still assigned. Absent / null / unknown code ⇒ nothing, as before. */}
        {message.assigneeId !== null &&
          message.assigneeId !== undefined &&
          autoRoutedReasonLabel(message.autoRoutedReason) && (
            <Tooltip
              content={autoRoutedTooltip(message.autoRoutedReason, message.autoRoutedMatches)}
              size="sm"
            >
              <span
                role="img"
                tabIndex={0}
                aria-label={
                  autoRoutedTooltip(message.autoRoutedReason, message.autoRoutedMatches) ?? undefined
                }
                data-testid="auto-routed-reason"
                className="inline-flex flex-shrink-0 items-center text-muted-foreground"
              >
                <Sparkles className="w-3 h-3" />
              </span>
            </Tooltip>
          )}
      </div>

      {/* Category */}
      {categories.length > 0 && (
        <>
          <div className="flex items-center gap-2 min-w-0">
            <span className={`flex-shrink-0 ${LABEL} text-muted-foreground ${labelWidth}`}>
              Category
            </span>
            <Select
              value={
                message.categoryId !== null && message.categoryId !== undefined
                  ? String(message.categoryId)
                  : ''
              }
              onChange={(val) => onSetCategory(val ? Number(val) : null)}
              options={[
                { value: '', label: 'No category' },
                ...categories.map((cat) => ({ value: String(cat.id), label: cat.name })),
              ]}
              disabled={updatingCategory}
              aria-label="Category"
              variant="value"
              className="min-w-0"
              mobileSheet={card}
            />
          </div>
        </>
      )}

      {/* Labels — shown when there is something to SEE or something to DO. Gating this
          on `allLabels.length > 0` alone hid the only inline path to the FIRST label:
          the "Create …" affordance lives inside the picker, behind the button below, so
          a workspace with no labels could never create one from a message. */}
      {showLabelRow && (
        <>
          <div className="flex items-center gap-[5px] min-w-0 flex-wrap">
            {(rows || card) && (
              <span className={`flex-shrink-0 ${LABEL} text-muted-foreground ${labelWidth}`}>
                Labels
              </span>
            )}
            {messageLabels.map((label) => {
              // A label the thread shows through its contact or linked ticket is changed there:
              // the thread's remove only takes off its own, so an × here would do nothing.
              const inherited = inheritedLabelText(label.source);
              const removable = hasManageLabels && !inherited;
              const pill = (
                // v4 `.tagpill[data-t]`: a tint of the label colour with a 7px dot, not a solid fill.
                <span
                  key={label.id}
                  data-testid="label-pill"
                  className={`inline-flex items-center gap-[5px] h-[22px] pl-[7px] ${removable ? 'pr-1' : 'pr-2'} rounded-full border text-[11.5px] font-medium whitespace-nowrap ${inherited ? 'border-dashed ' : ''}${tintedChip(label.color, 0.12).className}`}
                  style={tintedChip(label.color, 0.12).style}
                >
                  <span
                    aria-hidden
                    className="w-[7px] h-[7px] rounded-full flex-none"
                    style={{ background: safeCssColor(label.color) }}
                  />
                  {label.name}
                  {inherited && (
                    <span className="sr-only">
                      {label.source === 'contact'
                        ? ' (from the contact)'
                        : ' (from the linked ticket)'}
                    </span>
                  )}
                  {removable && (
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => onToggleLabel(label)}
                      className="flex items-center justify-center w-3.5 h-3.5 p-0 rounded-full text-muted-foreground hover:text-foreground hover:bg-transparent transition-colors"
                      aria-label={`Remove ${label.name}`}
                    >
                      <X className="w-2 h-2" />
                    </Button>
                  )}
                </span>
              );
              return inherited ? (
                <Tooltip key={label.id} content={inherited} size="sm">
                  {pill}
                </Tooltip>
              ) : (
                pill
              );
            })}

            {hasManageLabels && (
              <Select
                variant="popover"
                multi
                aria-label="Labels"
                // Open state stays with the parent: it drives the phone scrim, Esc and close-after-create.
                open={showLabelPicker}
                onOpenChange={(next) => {
                  if (!next) onCloseLabelPicker();
                  else if (!showLabelPicker) onToggleLabelPicker();
                  // A failed load is retried each time the picker opens — not a dead end.
                  if (next && labelsStatus === 'error') onRetryLabels?.();
                }}
                popoverWidth={LABEL_PICKER_WIDTH_PX}
                panelProps={{ 'data-label-picker': true }}
                // Rows only from a list known to be current: ticking during a reload let the
                // reload's older answer overwrite the tick just made (the chip vanished).
                // Another team's label is listed but greyed, with its team named; one shown through
                // the contact or ticket likewise (labelScope). A thread still waiting for a team
                // has none yet: its stored team is only a placeholder (see labelOutOfScope).
                options={labelPickerOptions({
                  labels: labelsStatus === 'ready' ? allLabels : [],
                  itemTeamId: needsRouting ? null : (message.departmentId ?? null),
                  teamName: (id) => allDepts.find((dept) => dept.id === id)?.name,
                  applied: messageLabels,
                })}
                value={listedAssignedIds}
                onChange={(next) => {
                  // One tick or untick per change: hand that one label to the parent's toggle.
                  const changed =
                    next.find((id) => !listedAssignedIds.includes(id)) ??
                    listedAssignedIds.find((id) => !next.includes(id));
                  const label = allLabels.find((candidate) => String(candidate.id) === changed);
                  if (label) onToggleLabel(label);
                }}
                // Only once the list is known: before that "Create Bug" would duplicate an existing Bug.
                creatable={canCreateHere && labelsStatus === 'ready'}
                onCreate={(name) => void onCreateLabel?.(name)}
                placeholder={
                  canCreateHere && labelsStatus === 'ready' ? 'Search or create…' : 'Search…'
                }
                noOptionsMessage={() =>
                  labelPickerEmptyText(labelsStatus, allLabels.length, canCreateHere)
                }
                trigger={({ toggle }) => (
                  <Button
                    ref={labelBtnRef}
                    variant="ghost"
                    onClick={toggle}
                    className={`inline-flex flex-shrink-0 justify-center items-center py-0 px-2 ${card ? 'h-[30px] w-[30px]' : 'h-5'} rounded-full text-muted-foreground hover:text-foreground hover:bg-accent border border-dashed border-border-strong transition-colors`}
                    aria-label="Add label"
                    title="Add label"
                  >
                    <Plus className="w-2.5 h-2.5" />
                  </Button>
                )}
              />
            )}
          </div>
        </>
      )}
    </div>
  );
}
