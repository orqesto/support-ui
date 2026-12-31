import { usePermissions } from '@/hooks/usePermissions';
import { Permission } from '@/types/roles';
import { ChatWidgetSettings } from './ChatWidgetSettings';
import { CustomApiSection } from './customApi/CustomApiSection';
import { MessageSourcesSettings } from './MessageSourcesSettings';
import { DatabaseConfigCard } from './providers/DatabaseConfigCard';
import { ObjectStorageConfigCard } from './providers/ObjectStorageConfigCard';
import { SettingsSections } from './SettingsSections';
import { TicketAutomationSettings } from './TicketAutomationSettings';
import { ZendeskImportSettings } from './zendeskImport/ZendeskImportSettings';

type Props = {
  /** Section id from the address (`/settings#integrations/database`). */
  section?: string;
};

/**
 * Settings › Integrations: what Odly is connected to.
 *
 * Channels and Jira show to everyone who sees the tab. Chat widgets, Object storage, Database and
 * Custom APIs are per-workspace configuration an org admin can own: they need MANAGE_INTEGRATIONS,
 * which their save endpoints require anyway. Zendesk import writes the whole workspace's history:
 * MANAGE_ORGANIZATION, as the backend routes require (a moderator sees Integrations, not the
 * import).
 */
export const ConnectedServicesSettings = ({ section }: Props) => {
  const { hasPermission, isOrgAdmin } = usePermissions();
  const canManageIntegrations = hasPermission(Permission.MANAGE_INTEGRATIONS);
  const canImport = hasPermission(Permission.MANAGE_ORGANIZATION);

  const hidden = (sectionId: string): boolean => {
    if (sectionId === 'message-sources' || sectionId === 'ticket-automation') return false;
    if (sectionId === 'import') return !canImport;
    return !canManageIntegrations;
  };

  return (
    <SettingsSections tabId="integrations" section={section} hidden={hidden}>
      {(active) => (
        <>
          {active === 'message-sources' && <MessageSourcesSettings />}
          {active === 'ticket-automation' && <TicketAutomationSettings />}
          {active === 'chat-widgets' && <ChatWidgetSettings />}
          {active === 'import' && <ZendeskImportSettings />}
          {active === 'object-storage' && <ObjectStorageConfigCard />}
          {active === 'database' && <DatabaseConfigCard />}
          {active === 'custom-apis' && <CustomApiSection canManageVendors={isOrgAdmin} />}
        </>
      )}
    </SettingsSections>
  );
};
