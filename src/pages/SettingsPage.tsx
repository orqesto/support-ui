import {
  Bell,
  Settings,
  ShieldAlert,
  BrainCog,
  Database,
  User,
  Layers,
  Plug,
  KeyRound,
  MessageSquareReply,
  UsersRound,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Tabs, type Tab } from '@/components/ui/Tabs';
import {
  AIConfigSettings,
  ConnectedServicesSettings,
  OrganizationSettings,
  ProfileSettings,
  NotificationPreferencesSettings,
  RulesSettings,
  WorkspaceNotificationsSettings,
  SystemSettings,
  SignInSettings,
  RepliesSettings,
  TeamsSettings,
  AdvancedToggle,
  useShowAdvanced,
} from '@/features/settings';
import { usePermissions } from '@/hooks/usePermissions';
import { useAuthStore } from '@/stores/authStore';
import { Permission } from '@/types/roles';
import { currentSettingsPlace, settingsTabInfo } from '@/lib/settingsMap';

export type SettingsTabContext = {
  isGlobalAdmin: boolean;
  /** True when the current user is an org_admin in the active organization.
   *  UX gate only — the BE `requireOrgAdmin` is the real authority. */
  isOrgAdmin: boolean;
  /** Sub-section parsed from the URL hash (the part after `<tab>/`). Empty when
   *  no sub-section is in the URL — child components fall back to their own
   *  default. Drives deep-linking (e.g. `/settings#ai/learning`,
   *  `/settings#rules/spam`). */
  section: string;
  /** Does the caller hold `permission` in the active workspace (role + overrides)? UX gate —
   *  each tab mirrors the permission the server checks on that tab's reads. */
  can: (permission: Permission) => boolean;
};

type SettingsTabDef = {
  id: string;
  label: string;
  icon: LucideIcon;
  description: string;
  render: (ctx: SettingsTabContext) => ReactNode;
  /** When false (or undefined returning false), the tab is excluded from nav + render. */
  visible?: (ctx: SettingsTabContext) => boolean;
  /** Behind "Show advanced settings" unless the URL asks for it (settings simplification, 2026-11-23). */
  advanced?: boolean;
  /** True when every section this person may see is advanced: the tab then behaves as `advanced`. */
  onlyAdvanced?: (ctx: SettingsTabContext) => boolean;
};

const SETTINGS_TABS: SettingsTabDef[] = [
  {
    // Personal settings (account, signature, notification preferences): every member. The
    // workspace tabs below need the permission the server checks on their reads — before
    // 2026-11-06 only the sidebar link was hidden, so an Associate who opened /settings by
    // URL saw the Workspace, AI, Integrations and Rules tabs.
    ...settingsTabInfo('profile'),
    icon: User,
    render: () => (
      <div className="space-y-8">
        <ProfileSettings />
        <NotificationPreferencesSettings />
      </div>
    ),
  },
  {
    ...settingsTabInfo('organization'),
    icon: Layers,
    render: (ctx) => <OrganizationSettings section={ctx.section} />,
    visible: (ctx) => ctx.can(Permission.VIEW_ORGANIZATION_SETTINGS),
  },
  {
    ...settingsTabInfo('integrations'),
    icon: Plug,
    render: (ctx) => <ConnectedServicesSettings section={ctx.section} />,
    visible: (ctx) => ctx.can(Permission.VIEW_INTEGRATIONS),
  },
  {
    ...settingsTabInfo('teams'),
    icon: UsersRound,
    render: () => <TeamsSettings />,
    visible: (ctx) => ctx.isGlobalAdmin || ctx.isOrgAdmin,
  },
  {
    ...settingsTabInfo('rules'),
    icon: ShieldAlert,
    render: (ctx) => <RulesSettings section={ctx.section} />,
    // The rule sections need VIEW_AI_SETTINGS; routing skills (from the Workspace tab) needs
    // MANAGE_ROUTING_RULES and VIEW_ORGANIZATION_SETTINGS. The tab shows for either, so nobody
    // lost routing skills when it moved; RulesSettings hides the sections a person may not see.
    visible: (ctx) =>
      ctx.can(Permission.VIEW_AI_SETTINGS) ||
      ctx.isGlobalAdmin ||
      (ctx.can(Permission.MANAGE_ROUTING_RULES) && ctx.can(Permission.VIEW_ORGANIZATION_SETTINGS)),
    // Priority and Routing rules are the tab's plain sections; without them there is nothing to
    // show until Advanced is on.
    onlyAdvanced: (ctx) =>
      !ctx.isGlobalAdmin &&
      !(ctx.can(Permission.VIEW_AI_SETTINGS) && ctx.can(Permission.MANAGE_ROUTING_RULES)),
  },
  {
    // What Odly sends or offers as a reply. Its sections came from the AI and Rules tabs, which
    // both needed VIEW_AI_SETTINGS, so this tab does.
    ...settingsTabInfo('replies'),
    icon: MessageSquareReply,
    render: (ctx) => <RepliesSettings section={ctx.section} />,
    visible: (ctx) => ctx.can(Permission.VIEW_AI_SETTINGS),
  },
  {
    ...settingsTabInfo('ai'),
    icon: BrainCog,
    render: (ctx) => <AIConfigSettings section={ctx.section} />,
    // The AI sections need VIEW_AI_SETTINGS. AI providers (from Integrations) and the AI budget
    // (from Workspace) keep their own rules, so the tab shows for any of the three and
    // AIConfigSettings hides the sections a person may not see.
    visible: (ctx) =>
      ctx.can(Permission.VIEW_AI_SETTINGS) ||
      (ctx.can(Permission.VIEW_INTEGRATIONS) && ctx.can(Permission.MANAGE_INTEGRATIONS)) ||
      ((ctx.isGlobalAdmin || ctx.isOrgAdmin) && ctx.can(Permission.VIEW_ORGANIZATION_SETTINGS)),
  },
  {
    // The Slack connect callback returns to `/settings?tab=notifications`; the bell's
    // `slack_connection_broken` item links to `/settings#notifications` — so the id stays. The
    // label names Slack: a plain "Notifications" read as the personal notification preferences,
    // which live under Profile.
    ...settingsTabInfo('notifications'),
    icon: Bell,
    render: (ctx) => <WorkspaceNotificationsSettings section={ctx.section} />,
    visible: (ctx) => ctx.isGlobalAdmin || ctx.isOrgAdmin,
  },
  {
    // How members sign in. The two-factor policy, SSO and SCIM were each admin-only before they
    // were gathered here (2026-12-31), so the tab is.
    ...settingsTabInfo('sign-in'),
    icon: KeyRound,
    render: (ctx) => <SignInSettings section={ctx.section} />,
    visible: (ctx) => ctx.isGlobalAdmin || ctx.isOrgAdmin,
  },
  {
    ...settingsTabInfo('system'),
    icon: Database,
    render: (ctx) => <SystemSettings section={ctx.section} isGlobalAdmin={ctx.isGlobalAdmin} />,
    // GLOBAL-ADMIN only. Every sub-section is now global-admin: Cleanup hits the
    // /api/system/* routes the backend locked to global-admin (BE #272), and
    // Deleted Messages / Orphaned Outbound were already global-only. Showing this
    // to org_admins left them clicking cleanup buttons that 403.
    visible: (ctx) => ctx.isGlobalAdmin,
  },
];

const DEFAULT_TAB_ID = 'profile';

export const SettingsPage = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const { hasPermission } = usePermissions();
  const isGlobalAdmin = user?.role === 'admin';
  const isOrgAdmin = user?.organizationRole === 'org_admin';

  // Hash format: `#<tab>` or `#<tab>/<section>`. Strip any `?<query>` tail
  // FIRST so children get a clean section id regardless of whether a
  // deep-link copy/paste embedded a focus param inside the hash (browsers
  // treat everything after `#` as opaque — react-router's location.search
  // is empty in that case). Split on the first `/` for the section.
  const [showAdvanced] = useShowAdvanced();
  const rawHash = location.hash.replace('#', '');
  const hashWithoutQuery = rawHash.split('?')[0];
  // `?tab=<id>` is the shape people reach for (and the one the docs and several
  // external links use); only `#<tab>` used to work, so those links silently landed
  // on the default tab. Accept both, with the hash winning when both are present
  // because it is the form this page writes back on every tab change.
  const queryTab = new URLSearchParams(location.search).get('tab') ?? '';
  const [hashTabRaw, ...hashRest] = hashWithoutQuery.split('/');
  // Backend emails about the plan link to `/settings?tab=billing`. Settings has no such tab (the
  // link used to land on Profile); billing is the Subscription page.
  const toSubscription = !hashTabRaw && queryTab === 'billing';
  useEffect(() => {
    if (toSubscription) void navigate('/subscription', { replace: true });
  }, [toSubscription, navigate]);
  // An address from before a section moved lands where the section is now.
  const place = currentSettingsPlace(hashTabRaw || queryTab, hashRest.join('/'));
  const hashTab = place.tabId;
  const hashSection = place.sectionId;
  // Show the current address, keeping any query before the hash and any `?…` tail inside it.
  const hashTail = rawHash.includes('?') ? rawHash.slice(rawHash.indexOf('?')) : '';
  const movedTo = place.moved
    ? `#${hashTab}${hashSection ? `/${hashSection}` : ''}${hashTail}`
    : null;
  useEffect(() => {
    if (!movedTo) return;
    const search = new URLSearchParams(location.search);
    search.delete('tab');
    const query = search.toString();
    void navigate(`${query ? `?${query}` : ''}${movedTo}`, { replace: true });
  }, [movedTo, location.search, navigate]);

  const ctx: SettingsTabContext = {
    isGlobalAdmin,
    isOrgAdmin,
    section: hashSection,
    can: hasPermission,
  };

  const visibleTabs = SETTINGS_TABS.filter((tab) => (tab.visible ? tab.visible(ctx) : true)).filter(
    (tab) => !(tab.advanced || tab.onlyAdvanced?.(ctx)) || showAdvanced || tab.id === hashTab
  );
  const validIds = visibleTabs.map((tab) => tab.id);

  const activeTabId = validIds.includes(hashTab) ? hashTab : DEFAULT_TAB_ID;

  const handleTabChange = (tabId: string) => {
    // Drop any sub-section when switching top tabs — the new tab's child will
    // pick its own default. Sub-section navigation happens inside the child.
    navigate('#' + tabId, { replace: true });
  };

  const tabs: Tab<string>[] = visibleTabs.map((tab) => ({
    id: tab.id,
    label: tab.label,
    icon: tab.icon,
    description: tab.description,
  }));

  const activeTab = visibleTabs.find((tab) => tab.id === activeTabId);

  return (
    <>
      <div className="px-2 mx-auto space-y-4 w-full">
        <div className="flex justify-between items-center">
          <div className="flex gap-3 items-center">
            <div className="p-2 rounded-lg bg-muted">
              <Settings className="w-6 h-6 text-muted-foreground" />
            </div>
            <div>
              <h1 className="font-display text-2xl font-bold">Settings</h1>
              <p className="text-muted-foreground">Your account and how this workspace is set up</p>
            </div>
          </div>
        </div>

        <Tabs
          tabs={tabs}
          activeTab={activeTabId}
          onTabChange={handleTabChange}
          variant="default"
          size="md"
          fullWidth
        >
          {activeTab?.advanced && (
            // On SSO / SCIM: switching Advanced off leaves the tab it just hid.
            <AdvancedToggle onTurnOff={() => void navigate('#profile', { replace: true })} />
          )}
          {activeTab?.render(ctx)}
        </Tabs>
      </div>
    </>
  );
};
