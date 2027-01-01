import { SettingsSections } from './SettingsSections';
import { SecuritySettings } from './SecuritySettings';
import { SSOConfigSettings } from './SSOConfigSettings';
import { SCIMConfigSettings } from './SCIMConfigSettings';
import { usePermissions } from '@/hooks/usePermissions';
import { Permission } from '@/types/roles';

type Props = {
  /** Section from the address (`/settings#sign-in/sso`). */
  section?: string;
};

/**
 * Settings › Sign-in: how members sign in. The two-factor policy came from the Workspace tab; SSO
 * and SCIM were tabs of their own. Workspace admins and global admins only, as each was before.
 */
export const SignInSettings = ({ section }: Props) => {
  const { hasPermission, isAdmin } = usePermissions();
  // As under Workspace: the policy is read with VIEW_ORGANIZATION_SETTINGS.
  const canSeePolicy = isAdmin || hasPermission(Permission.VIEW_ORGANIZATION_SETTINGS);
  return (
    <SettingsSections
      tabId="sign-in"
      section={section}
      hidden={(sectionId) => sectionId === 'security' && !canSeePolicy}
    >
      {(active) => (
        <>
          {active === 'security' && <SecuritySettings />}
          {active === 'sso' && <SSOConfigSettings />}
          {active === 'scim' && <SCIMConfigSettings />}
        </>
      )}
    </SettingsSections>
  );
};
