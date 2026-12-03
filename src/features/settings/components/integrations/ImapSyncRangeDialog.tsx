import { useState } from 'react';
import type { IntegrationCardProps } from '@/features/settings/components/integrations/types';
import {
  rangeSavedMessage,
  syncRunningRefusal,
} from '@/features/settings/components/integrations/importRangeSave';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { DateRangePicker, formatRangeLabel, type DateRangeValue } from '@/components/ui/DateRangePicker';
import { Dialog, DialogContent } from '@/components/ui/Dialog';
import { Label } from '@/components/ui/Label';
import { imapEarliestDay, importRangePatch, importRangeValue } from '@/lib/importRange';
import { isMicrosoftSource } from '@/lib/mailSource';
import { logger } from '@/lib/logger';
import { integrationsService, type Integration } from '@/services/integrations.service';

const IMPORT_RANGE_OPTIONS = [
  { value: '7', label: 'Last 7 days' },
  { value: '30', label: 'Last 30 days' },
  { value: '90', label: 'Last 90 days' },
  { value: '0', label: 'All time (may take long)' },
];

/**
 * What a Microsoft 365 mailbox can be asked for. No "All time": the server reads at most a year
 * over IMAP, and takes 0 as its default of 30 days.
 */
export const MICROSOFT_RANGE_OPTIONS = [
  { value: '7', label: 'Last 7 Days' },
  { value: '30', label: 'Last 30 Days' },
  { value: '90', label: 'Last 90 Days' },
  { value: '180', label: 'Last 6 Months' },
  { value: '365', label: 'Last Year' },
];
/** The server's own default, also for a stored 0. */
export const MICROSOFT_DEFAULT_DAYS = 30;

type StoredRange = { bulkImportDays?: number; bulkImportSince?: string | null };
export const storedRange = (source: Integration): StoredRange =>
  (source.config as { email?: StoredRange } | undefined)?.email ?? {};

export const microsoftRange = (stored: StoredRange): DateRangeValue =>
  importRangeValue(
    // 0 and "not set" are both the server's default here.
    { ...stored, bulkImportDays: stored.bulkImportDays ? stored.bulkImportDays : undefined },
    MICROSOFT_DEFAULT_DAYS
  );

/** "Initial Sync Range" of a mailbox read over IMAP. Mounted while open. */
export const ImapSyncRangeDialog = ({
  source,
  onClose,
  onRefresh,
  onShowAlert,
}: {
  source: Integration;
  onClose: () => void;
} & Pick<IntegrationCardProps, 'onRefresh' | 'onShowAlert'>) => {
  const microsoft = isMicrosoftSource(source);
  const presets = microsoft ? MICROSOFT_RANGE_OPTIONS : IMPORT_RANGE_OPTIONS;
  // The saved range, not a fixed 7: the dialog shows what is set.
  const [importRange, setImportRange] = useState<DateRangeValue>(() =>
    microsoft ? microsoftRange(storedRange(source)) : importRangeValue(storedRange(source), 7)
  );
  const [rangeRefusal, setRangeRefusal] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    setRangeRefusal(null);
    try {
      const result = await integrationsService.update(source.id, {
        type: 'email',
        config: { email: importRangePatch(importRange) },
      });
      await onRefresh();
      onClose();
      onShowAlert({
        open: true,
        title: 'Sync Range Updated',
        description: rangeSavedMessage({
          importRestarted: result.importRestarted,
          enabled: source.enabled,
          rangeLabel: formatRangeLabel(importRange, presets),
        }),
        variant: 'success',
      });
    } catch (error) {
      logger.error('Failed to update sync range:', error);
      // A poll is running: nothing saved; keep the dialog and its values for a retry.
      const running = syncRunningRefusal(error);
      if (running) {
        setRangeRefusal(running);
        return;
      }
      onShowAlert({
        open: true,
        title: 'Update Failed',
        description: error instanceof Error ? error.message : 'Failed to update sync range',
        variant: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
      ariaLabel="Initial Sync Range"
      // A stray click must not lose the chosen range.
      dismissOnOverlayClick={false}
      className="mx-4 max-w-md"
      size="sm"
    >
      <DialogContent>
        <h3 className="font-display mb-2 text-lg font-semibold">Initial Sync Range</h3>
        <p className="mb-4 text-sm text-muted-foreground">
          Configure historical import range for <strong>{source.name}</strong>
        </p>

        <div className="mb-4">
          <Label className="mb-1">Fetch emails from:</Label>
          <div>
            <DateRangePicker
              ariaLabel="Fetch emails from"
              minDay={imapEarliestDay()}
              mode="single"
              presets={presets}
              value={importRange}
              onChange={setImportRange}
            />
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            How far back to fetch emails. Mail already imported is kept.
          </p>
        </div>
        {rangeRefusal && (
          <Alert variant="warning" className="mb-4">
            Not saved: {rangeRefusal}
          </Alert>
        )}

        <div className="flex gap-3 justify-end">
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={save} isLoading={saving}>
            Start Import
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
