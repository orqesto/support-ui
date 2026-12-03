import {
  MICROSOFT_RANGE_OPTIONS,
  microsoftRange,
} from '@/features/settings/components/integrations/ImapSyncRangeDialog';
import { rangeSavedMessage } from '@/features/settings/components/integrations/importRangeSave';
import type { AlertState } from '@/features/settings/components/integrations/types';
import { formatRangeLabel } from '@/components/ui/DateRangePicker';
import { integrationsService, type Integration } from '@/services/integrations.service';
import { sourceAddressLabel } from '@/services/sourceAddressLabel';

type Settings = {
  searchCriteria?: string;
  maxResults?: number;
  bulkImportMaxResults?: number;
  bulkImportDays?: number;
  bulkImportSince?: string | null;
  markImported?: { enabled: boolean; label?: string };
};

/**
 * Save the edit form of a Microsoft 365 mailbox: PATCH by id, only what the form edits. Never the
 * POST, which finds a mailbox by name and the header's team; and nothing of the sign-in.
 */
export const saveMicrosoftSettings = async (
  source: Integration,
  settings: Settings
): Promise<AlertState> => {
  const { searchCriteria, maxResults, bulkImportMaxResults, markImported } = settings;
  const { bulkImportDays, bulkImportSince } = settings;
  const { importRestarted } = await integrationsService.update(source.id, {
    type: 'email',
    config: {
      email: {
        searchCriteria,
        maxResults,
        bulkImportMaxResults,
        bulkImportDays,
        bulkImportSince,
        markImported,
      },
    },
  });
  const saved = `The settings were saved for ${sourceAddressLabel(source)}.`;
  const range = rangeSavedMessage({
    importRestarted,
    enabled: source.enabled,
    rangeLabel: formatRangeLabel(microsoftRange(settings), MICROSOFT_RANGE_OPTIONS),
  });
  return {
    open: true,
    title: 'Saved',
    description: importRestarted ? `${saved}\n\n${range}` : saved,
    variant: 'success',
  };
};
