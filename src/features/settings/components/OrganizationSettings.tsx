import { usePermissions } from '@/hooks/usePermissions';
import { Permission } from '@/types/roles';
import { AutomaticReplySubjectsSettings } from './AutomaticReplySubjectsSettings';
import { BusinessHoursSettings } from './BusinessHoursSettings';
import { CategoriesSettings } from './CategoriesSettings';
import { LabelsSettings } from './LabelsSettings';
import { OpenConversationWindowSettings } from './OpenConversationWindowSettings';
import { SettingsSections } from './SettingsSections';
import { SLAConfigSettings } from './SLAConfigSettings';
import { WorkspaceDetailsSettings } from './WorkspaceDetailsSettings';

type OrganizationSettingsProps = {
  /** Section id from the address (`/settings#organization/labels`). */
  section?: string;
};

/**
 * Settings › Workspace: what this workspace is, and how work is classified and measured.
 *
 * The tab is reachable by moderators (VIEW_ORGANIZATION_SETTINGS). Two sections configure
 * workspace-wide policy and are for workspace and platform admins only: Business hours (the
 * working calendar every response metric reads) and Open threads. SLA targets is for admins and
 * moderators (owner, 2026-11-16): saving needs MANAGE_SLA_CONFIG on the backend, reading needs
 * VIEW_ORGANIZATION_SETTINGS. These are what is offered; the backend is the authority.
 */
export const OrganizationSettings = ({ section }: OrganizationSettingsProps = {}) => {
  const { isAdmin, isOrgAdmin, hasPermission } = usePermissions();
  const canManageOrgPolicy = isAdmin || isOrgAdmin;
  const canManageSla =
    isAdmin ||
    (hasPermission(Permission.MANAGE_SLA_CONFIG) &&
      hasPermission(Permission.VIEW_ORGANIZATION_SETTINGS));

  const hidden = (sectionId: string): boolean => {
    if (sectionId === 'business-hours' || sectionId === 'open-conversations')
      return !canManageOrgPolicy;
    if (sectionId === 'sla-config') return !canManageSla;
    return false;
  };

  return (
    <SettingsSections tabId="organization" section={section} hidden={hidden}>
      {(active) => (
        <>
          {active === 'details' && <WorkspaceDetailsSettings />}
          {active === 'categories' && <CategoriesSettings />}
          {active === 'labels' && <LabelsSettings />}
          {active === 'sla-config' && <SLAConfigSettings />}
          {active === 'business-hours' && <BusinessHoursSettings />}
          {active === 'open-conversations' && <OpenConversationWindowSettings />}
          {/* Not admin-only: any member may read the list; the card itself offers editing to admins. */}
          {active === 'automatic-replies' && <AutomaticReplySubjectsSettings />}
        </>
      )}
    </SettingsSections>
  );
};
