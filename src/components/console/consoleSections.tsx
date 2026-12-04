import { lazy, type ComponentType } from 'react';
import {
  LayoutDashboard,
  Building2,
  Users,
  UsersRound,
  KeyRound,
  ShieldAlert,
  ShieldCheck,
  ScrollText,
  Settings,
  Network,
  Coins,
  CreditCard,
  Package,
  ServerCog,
  SlidersHorizontal,
  Database,
  ToggleLeft,
  MailOpen,
  Blocks,
  Library,
  Wrench,
  BellRing,
  type LucideIcon,
} from 'lucide-react';
import { RULE_LIBRARY_CONSOLE_FLAG } from '@/pages/console/ruleLibraryConsoleFlag';

/**
 * Declarative console section registry — the single source of truth for BOTH the
 * AdminShell sidebar and the child <Route>s generated in App.tsx (mirrors
 * SettingsPage's SETTINGS_TABS pattern). The nav entry and route stay in sync
 * because both read this array. As of 05-09 every section mounts its real page.
 */
export type ConsoleScopeCtx = {
  scope: 'alliance' | 'platform' | null;
  isGlobalAdmin: boolean;
  allianceId: number | null;
  /** Licensed single-tenant box — see useBackendVersion. False while the health call is in flight. */
  selfHostedDeployment: boolean;
};

export type ConsoleSection = {
  id: string;
  label: string;
  icon: LucideIcon;
  /** Path segment relative to `/console/alliance/:allianceId` ('' = index). */
  path: string;
  index?: boolean;
  element: ComponentType;
  /** UX gate only — the BE re-validates every call. Defaults to always-visible. */
  visible?: (ctx: ConsoleScopeCtx) => boolean;
  /**
   * A `ui.*` flag that must be ON for the nav entry to show. Strict: a global admin does not see
   * it while the flag is off (no staff preview), and a key the backend does not serve reads as off.
   * The page itself carries the same gate for a direct URL.
   */
  flag?: string;
};

const ConsoleOverview = lazy(() =>
  import('@/pages/console/ConsoleOverview').then((mod) => ({ default: mod.ConsoleOverview }))
);
const ConsoleOrganizations = lazy(() =>
  import('@/pages/console/ConsoleOrganizations').then((mod) => ({ default: mod.ConsoleOrganizations }))
);
const ConsoleMembers = lazy(() =>
  import('@/pages/console/ConsoleMembers').then((mod) => ({ default: mod.ConsoleMembers }))
);
const ConsoleGroups = lazy(() =>
  import('@/pages/console/ConsoleGroups').then((mod) => ({ default: mod.ConsoleGroups }))
);
const ConsoleIdentity = lazy(() =>
  import('@/pages/console/ConsoleIdentity').then((mod) => ({ default: mod.ConsoleIdentity }))
);
const ConsoleProvisioning = lazy(() =>
  import('@/pages/console/ConsoleProvisioning').then((mod) => ({ default: mod.ConsoleProvisioning }))
);
const ConsoleAudit = lazy(() =>
  import('@/pages/console/ConsoleAudit').then((mod) => ({ default: mod.ConsoleAudit }))
);
const ConsoleAiBudget = lazy(() =>
  import('@/pages/console/ConsoleAiBudget').then((mod) => ({ default: mod.ConsoleAiBudget }))
);
const ConsoleSettings = lazy(() =>
  import('@/pages/console/ConsoleSettings').then((mod) => ({ default: mod.ConsoleSettings }))
);

export const CONSOLE_SECTIONS: ConsoleSection[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard, path: '', index: true, element: ConsoleOverview },
  { id: 'organizations', label: 'Workspaces', icon: Building2, path: 'organizations', element: ConsoleOrganizations },
  { id: 'ai-budget', label: 'AI budget', icon: Coins, path: 'ai-budget', element: ConsoleAiBudget },
  { id: 'members', label: 'Members', icon: Users, path: 'members', element: ConsoleMembers },
  { id: 'groups', label: 'Groups', icon: UsersRound, path: 'groups', element: ConsoleGroups },
  { id: 'identity', label: 'Identity', icon: KeyRound, path: 'identity', element: ConsoleIdentity },
  { id: 'provisioning', label: 'Provisioning', icon: ShieldCheck, path: 'provisioning', element: ConsoleProvisioning },
  { id: 'audit', label: 'Audit', icon: ScrollText, path: 'audit', element: ConsoleAudit },
  { id: 'settings', label: 'Settings', icon: Settings, path: 'settings', element: ConsoleSettings },
];

// Platform console pages. P1 landed Organizations/Billing/Usage (reusing existing admin
// components); P2 adds Overview/Alliances/Users/System/Audit — every section now mounts a
// real surface. Kept separate from CONSOLE_SECTIONS so the alliance shell/routes are untouched.
const PlatformOverview = lazy(() =>
  import('@/pages/console/PlatformOverview').then((mod) => ({ default: mod.PlatformOverview }))
);
const PlatformAlliances = lazy(() =>
  import('@/pages/console/PlatformAlliances').then((mod) => ({ default: mod.PlatformAlliances }))
);
const PlatformOrganizations = lazy(() =>
  import('@/pages/console/PlatformOrganizations').then((mod) => ({ default: mod.PlatformOrganizations }))
);
const PlatformUsers = lazy(() =>
  import('@/pages/console/PlatformUsers').then((mod) => ({ default: mod.PlatformUsers }))
);
const PlatformUserPage = lazy(() =>
  import('@/pages/console/PlatformUserPage').then((mod) => ({ default: mod.PlatformUserPage }))
);
const PlatformBilling = lazy(() =>
  import('@/pages/console/PlatformBilling').then((mod) => ({ default: mod.PlatformBilling }))
);
const PlatformUsage = lazy(() =>
  import('@/pages/console/PlatformUsage').then((mod) => ({ default: mod.PlatformUsage }))
);
const PlatformSystem = lazy(() =>
  import('@/pages/console/PlatformSystem').then((mod) => ({ default: mod.PlatformSystem }))
);
const PlatformMaintenance = lazy(() =>
  import('@/pages/console/PlatformMaintenance').then((mod) => ({ default: mod.PlatformMaintenance }))
);
const PlatformDatabases = lazy(() =>
  import('@/pages/console/PlatformDatabases').then((mod) => ({ default: mod.PlatformDatabases }))
);
const PlatformDefaults = lazy(() =>
  import('@/pages/console/PlatformDefaults').then((mod) => ({ default: mod.PlatformDefaults }))
);
const PlatformFeatureFlags = lazy(() =>
  import('@/pages/console/PlatformFeatureFlags').then((mod) => ({ default: mod.PlatformFeatureFlags }))
);
const PlatformAlertsSlack = lazy(() =>
  import('@/components/console/PlatformAlertsSlack').then((mod) => ({ default: mod.PlatformAlertsSlack }))
);
const PlatformHipaa = lazy(() => import('@/pages/console/PlatformHipaa'));
const PlatformAudit = lazy(() =>
  import('@/pages/console/PlatformAudit').then((mod) => ({ default: mod.PlatformAudit }))
);
const PlatformTeamPresets = lazy(() =>
  import('@/pages/console/ruleLibraryConsole').then((mod) => ({ default: mod.PlatformTeamPresets }))
);
const PlatformRuleLibrary = lazy(() =>
  import('@/pages/console/ruleLibraryConsole').then((mod) => ({ default: mod.PlatformRuleLibrary }))
);
const PlatformCustomApiTemplates = lazy(() =>
  import('@/pages/console/PlatformCustomApiTemplates').then((mod) => ({ default: mod.PlatformCustomApiTemplates }))
);
// System-wide email templates (invitation / verification / password-reset). Global-admin
// scoped, so it lives in the platform console rather than the main app nav.
const PlatformAiSpend = lazy(() =>
  import('@/pages/console/PlatformAiSpend').then((mod) => ({ default: mod.PlatformAiSpend }))
);
const PlatformBudgetGroup = lazy(() =>
  import('@/pages/console/PlatformBudgetGroup').then((mod) => ({ default: mod.PlatformBudgetGroup }))
);
const PlatformEmailTemplates = lazy(() =>
  import('@/pages/EmailTemplatesPage').then((mod) => ({ default: mod.EmailTemplates }))
);

/**
 * Platform (global-admin) console sections — same shell, platform scope. Paths are
 * relative to `/console/platform`. Every section mounts its real page as of P2.
 */
const globalAdminOnly = (ctx: ConsoleScopeCtx): boolean => ctx.isGlobalAdmin;

export const PLATFORM_SECTIONS: ConsoleSection[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard, path: '', index: true, element: PlatformOverview },
  { id: 'alliances', label: 'Organisations', icon: Network, path: 'organisations', element: PlatformAlliances },
  { id: 'organizations', label: 'Workspaces', icon: Building2, path: 'organizations', element: PlatformOrganizations },
  { id: 'users', label: 'Users', icon: Users, path: 'users', element: PlatformUsers },
  {
    // One person, opened from the directory. Routes are generated from this array
    // unconditionally and `visible` filters the NAV only, so a hidden section is how a
    // detail page gets a URL without becoming a sidebar entry.
    id: 'user-detail',
    label: 'User',
    icon: Users,
    path: 'users/:userId',
    element: PlatformUserPage,
    visible: () => false,
  },
  { id: 'usage', label: 'Subscriptions', icon: CreditCard, path: 'usage', element: PlatformUsage },
  { id: 'ai-spend', label: 'AI Spend', icon: Coins, path: 'ai-spend', element: PlatformAiSpend },
  {
    // One organisation's or standalone workspace's AI budget (per billing period), opened from AI Spend.
    id: 'ai-spend-group',
    label: 'AI Spend group',
    icon: Coins,
    path: 'ai-spend/groups/:key',
    element: PlatformBudgetGroup,
    visible: () => false,
  },
  {
    id: 'billing',
    label: 'Plans & Pricing',
    icon: Package,
    path: 'billing',
    element: PlatformBilling,
    // A licensed box has no catalog to sell from. Nav only — PlatformBilling guards the
    // URL itself, since the routes are generated from this array unconditionally.
    visible: (ctx) => !ctx.selfHostedDeployment,
  },
  { id: 'system', label: 'System', icon: ServerCog, path: 'system', element: PlatformSystem },
  {
    // This deployment's health alerts in Slack (CPU, memory, database, queues, disk). The Slack
    // OAuth callback redirects to /console/platform/alerts, so the path is fixed. The whole
    // platform console is global-admin-only already; this keeps the nav honest on its own.
    id: 'alerts',
    label: 'Alerts',
    icon: BellRing,
    path: 'alerts',
    element: PlatformAlertsSlack,
    visible: globalAdminOnly,
  },
  // Background jobs (on/off, last run) and one-off repairs (Check → Apply), 2026-10-20.
  { id: 'maintenance', label: 'Maintenance', icon: Wrench, path: 'maintenance', element: PlatformMaintenance },
  // Where each workspace's data lives (BYODB): retention window, Free-on-managed deadlines,
  // own databases that stopped answering. Next to System because it is an operator's page.
  { id: 'databases', label: 'Databases', icon: Database, path: 'databases', element: PlatformDatabases },
  { id: 'defaults', label: 'Platform Defaults', icon: SlidersHorizontal, path: 'defaults', element: PlatformDefaults },
  // Read only: HIPAA mode is a server setting, so there is nothing to change here.
  {
    id: 'hipaa',
    label: 'HIPAA mode',
    icon: ShieldAlert,
    path: 'hipaa',
    element: PlatformHipaa,
    visible: globalAdminOnly,
  },
  // Next to Platform Defaults on purpose: both answer "why is the product behaving
  // this way for this tenant", one through settings and one through flags.
  { id: 'feature-flags', label: 'Feature Flags', icon: ToggleLeft, path: 'feature-flags', element: PlatformFeatureFlags },
  { id: 'email-templates', label: 'Email Templates', icon: MailOpen, path: 'email-templates', element: PlatformEmailTemplates },
  { id: 'custom-api-templates', label: 'Custom API Templates', icon: Blocks, path: 'custom-api-templates', element: PlatformCustomApiTemplates },
  // Behind the OFF `ui.rule_library_console` flag (owner): hidden from the nav and the page for everyone.
  { id: 'rule-library', label: 'Rule library', icon: Library, path: 'rule-library', element: PlatformRuleLibrary, flag: RULE_LIBRARY_CONSOLE_FLAG },
  { id: 'team-presets', label: 'Team presets', icon: Users, path: 'team-presets', element: PlatformTeamPresets, flag: RULE_LIBRARY_CONSOLE_FLAG },
  { id: 'audit', label: 'Audit', icon: ScrollText, path: 'audit', element: PlatformAudit },
];
