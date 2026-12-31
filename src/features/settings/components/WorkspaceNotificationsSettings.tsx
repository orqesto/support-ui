import { useEffect, useState } from 'react';
import { SettingsSections } from './SettingsSections';
import { SlackNotificationsSettings } from './SlackNotificationsSettings';
import { NotificationRoleDefaults } from './NotificationRoleDefaults';
import { loadRoleDefaults } from '@/features/settings/services/notificationRoleDefaultsShared';
import { useAuthStore } from '@/stores/authStore';

type Props = {
  /** Section from the address (`/settings#notifications/notification-roles`). */
  section?: string;
};

/**
 * Settings › Workspace notifications: who is told about what. Slack was the whole tab; the
 * defaults by role came from the Workspace tab (2026-12-31). Workspace admins and global admins
 * only, as both were. Slack stays first: the Slack connect return (`?tab=notifications&slack=…`)
 * and the bell's "Slack is disconnected" item land on the bare tab.
 */
export const WorkspaceNotificationsSettings = ({ section }: Props) => {
  // "Defaults by role" is hidden until the server shows it has the endpoint (an older backend
  // answers 403/400/404 for the path). The read is shared with the section and kept per workspace.
  const orgKey = useAuthStore(
    (state) => state.selectedOrganizationId ?? state.user?.organizationId ?? null
  );
  const [rolesAvailable, setRolesAvailable] = useState(false);
  useEffect(() => {
    setRolesAvailable(false);
    let live = true;
    loadRoleDefaults(orgKey)
      .then((res) => live && setRolesAvailable(res !== null))
      // A server error (5xx, network) says nothing about the endpoint: keep the section so the
      // admin can open it and press Try again, rather than hiding it until the next reload.
      .catch(() => live && setRolesAvailable(true));
    return () => {
      live = false;
    };
  }, [orgKey]);

  return (
    <SettingsSections
      tabId="notifications"
      section={section}
      hidden={(sectionId) => sectionId === 'notification-roles' && !rolesAvailable}
    >
      {(active) => (
        <>
          {active === 'slack' && <SlackNotificationsSettings />}
          {active === 'notification-roles' && <NotificationRoleDefaults />}
        </>
      )}
    </SettingsSections>
  );
};
