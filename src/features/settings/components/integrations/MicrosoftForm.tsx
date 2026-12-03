import { Building2 } from 'lucide-react';
import { MICROSOFT_RANGE_OPTIONS } from '@/features/settings/components/integrations/ImapSyncRangeDialog';
import { SourceKbToggle } from '@/features/settings/components/integrations/SourceKbToggle';
import { DepartmentMultiPicker } from '@/components/shared/DepartmentMultiPicker';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import type { useCreateSourceDepartments } from '@/features/settings/hooks/useCreateSourceDepartments';

/** What to import and for which teams, before the sign-in at Microsoft. */
export const MicrosoftForm = ({
  isKnowledgeBase,
  bulkImportDays,
  busy,
  departments,
  onKnowledgeBaseChange,
  onDaysChange,
  onConnect,
  onCancel,
}: {
  isKnowledgeBase: boolean;
  bulkImportDays: number;
  busy: boolean;
  departments: ReturnType<typeof useCreateSourceDepartments>;
  onKnowledgeBaseChange: (next: boolean) => void;
  onDaysChange: (days: number) => void;
  onConnect: () => void;
  onCancel: () => void;
}) => {
  const hasTeam = departments.selectedIds.length > 0;
  return (
    <div className="p-4 space-y-4 rounded-lg border bg-muted/50">
      <h4 className="font-display font-medium">Add a Microsoft 365 mailbox</h4>
      <SourceKbToggle checked={isKnowledgeBase} onChange={onKnowledgeBaseChange} />
      <div>
        <Select
          label="Historical Import Range"
          value={String(bulkImportDays)}
          onChange={(value) => onDaysChange(Number(value))}
          options={MICROSOFT_RANGE_OPTIONS}
        />
        <p className="mt-1 text-xs text-muted-foreground">
          How far back the first sync reads. After you sign in, you see how many messages that is
          before anything is imported.
        </p>
      </div>
      {departments.teamsEnabled && (
        <div className="space-y-2 pt-1">
          <p className="text-sm font-medium flex items-center gap-1">
            <Building2 className="w-3.5 h-3.5" aria-hidden /> Teams
          </p>
          <DepartmentMultiPicker
            allDepts={departments.departments}
            selected={departments.selectedIds}
            defaultId={departments.defaultId}
            loading={departments.loading}
            onSelectedChange={departments.setSelectedIds}
            onDefaultChange={departments.setDefaultId}
          />
          {!departments.loading && !hasTeam && (
            <p className="text-xs text-muted-foreground">
              {departments.departments.length === 0
                ? 'There are no teams yet. Create one first.'
                : 'Choose at least one team for mail from this mailbox.'}
            </p>
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-2 pt-1">
        <Button onClick={onConnect} isLoading={busy} disabled={!hasTeam || busy}>
          Connect with Microsoft
        </Button>
        <Button variant="outline" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
      </div>
    </div>
  );
};
