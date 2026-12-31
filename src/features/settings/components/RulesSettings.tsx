import { usePermissions } from '@/hooks/usePermissions';
import { Permission } from '@/types/roles';
import { DetectionRulesSettings } from './DetectionRulesSettings';
import { PriorityRulesSettings } from './PriorityRulesSettings';
import { ReplyTemplatesSettings } from './ReplyTemplatesSettings';
import { RoutingKeysSettings } from './RoutingKeysSettings';
import { RoutingRulesSettings } from './RoutingRulesSettings';
import { SettingsSections } from './SettingsSections';
import { SpamRulesSettings } from './SpamRulesSettings';

type RulesSettingsProps = {
  /** Section id from the address (`/settings#rules/routing`). */
  section?: string;
};

/**
 * Settings › Rules: what happens to a mail when it arrives. Spam, detection, routing and priority
 * rules, and the routing skills that assignment reads (moved here from the Workspace tab,
 * 2026-12-31, so everything about routing is in one tab).
 *
 * Each section keeps the rule it had. The rule sections were behind the tab's own
 * VIEW_AI_SETTINGS; routing skills never were, so that check is now per section and the tab is
 * shown to anyone who may see at least one of them (see SettingsPage).
 */
export const RulesSettings = ({ section }: RulesSettingsProps = {}) => {
  const { hasPermission, isAdmin } = usePermissions();
  const canViewRules = hasPermission(Permission.VIEW_AI_SETTINGS);
  // Routing and priority rules: every /api/routing-rules and /api/priority-rules route needs
  // MANAGE_ROUTING_RULES (workspace admins and moderators). Without it the sections are hidden
  // rather than a dead end.
  const canManageRouting = hasPermission(Permission.MANAGE_ROUTING_RULES);
  // Reply templates: every agent who can read messages uses them; who may change one is per
  // template (`canEdit`) and MANAGE_REPLY_TEMPLATES.
  const canSeeTemplates = hasPermission(Permission.VIEW_MESSAGES);
  // Routing skills is all editing and every call needs MANAGE_ROUTING_RULES; the page also reads
  // keys, mode and self-edit, which need VIEW_ORGANIZATION_SETTINGS. Without both an agent saw
  // every control, got 403 on each, and read a false "No routing keys defined yet".
  const canManageSkills =
    isAdmin || (canManageRouting && hasPermission(Permission.VIEW_ORGANIZATION_SETTINGS));

  const hidden = (sectionId: string): boolean => {
    if (sectionId === 'routing-skills') return !canManageSkills;
    if (!canViewRules) return true;
    if (sectionId === 'routing' || sectionId === 'priority') return !canManageRouting;
    if (sectionId === 'templates') return !canSeeTemplates;
    return false;
  };

  return (
    <SettingsSections tabId="rules" section={section} hidden={hidden}>
      {(active) => (
        <>
          {active === 'spam' && <SpamRulesSettings />}
          {active === 'detection' && <DetectionRulesSettings />}
          {active === 'routing' && <RoutingRulesSettings />}
          {active === 'routing-skills' && <RoutingKeysSettings />}
          {active === 'priority' && <PriorityRulesSettings />}
          {active === 'templates' && <ReplyTemplatesSettings />}
        </>
      )}
    </SettingsSections>
  );
};
