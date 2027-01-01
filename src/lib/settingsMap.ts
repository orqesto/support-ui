/**
 * Settings: every tab and section, as data. One list, so the page, its sections and any text or
 * link that names a place in Settings read the same names (the first step of regrouping Settings,
 * 2026-12-30). Data only: no React and nothing from a feature, so any layer may import it.
 *
 * Who may see a section is decided where the section is rendered, not here.
 */
export type SettingsSectionInfo<Id extends string = string> = {
  id: Id;
  label: string;
  description: string;
  /** Behind "Show advanced settings" unless a link asks for it. */
  advanced?: boolean;
};

export type SettingsTabInfo = {
  id: string;
  label: string;
  description: string;
  /** The whole tab is behind "Show advanced settings" unless a link asks for it. */
  advanced?: boolean;
  /** In the order shown. Empty: the tab is one page. */
  sections: readonly SettingsSectionInfo[];
};

export const SETTINGS_TABS_INFO: readonly SettingsTabInfo[] = [
  {
    id: 'profile',
    label: 'Profile',
    description: 'Manage your account and password',
    sections: [],
  },
  {
    id: 'organization',
    label: 'Workspace',
    description: 'What this workspace is, and how work is classified and measured',
    sections: [
      {
        id: 'details',
        label: 'Details',
        description: 'Workspace name and description',
      },
      {
        id: 'categories',
        label: 'Categories',
        description: 'Ticket categories and keywords',
      },
      {
        id: 'labels',
        label: 'Labels',
        description: 'Custom ticket labels',
      },
      {
        id: 'sla-config',
        label: 'SLA targets',
        description: 'Response and resolution time targets',
      },
      {
        id: 'business-hours',
        label: 'Business hours',
        description: 'Working calendar used for open-hours response times',
      },
      {
        id: 'open-conversations',
        label: 'Open threads',
        description: 'How old an email may be and still count as open work',
        advanced: true,
      },
      {
        id: 'automatic-replies',
        label: 'Automated emails to ignore',
        description:
          'Subjects of automatic emails that do not count as your answer. This does not send anything.',
        advanced: true,
      },
    ],
  },
  {
    id: 'integrations',
    label: 'Integrations',
    description: 'Connect channels, ticket systems and your own services',
    sections: [
      {
        id: 'message-sources',
        label: 'Channels',
        description: 'Mailboxes, Telegram, Slack and the other places mail comes from',
      },
      {
        id: 'ticket-automation',
        label: 'Jira',
        description: 'The Jira connection and how tickets are created',
      },
      {
        id: 'chat-widgets',
        label: 'Chat widgets',
        description: 'Create embeddable AI chat widgets',
      },
      {
        id: 'import',
        label: 'Zendesk import',
        description: 'Move your Zendesk tickets over as threads',
      },
      {
        id: 'object-storage',
        label: 'Object storage',
        description: 'Store attachments in your own S3 bucket',
        advanced: true,
      },
      {
        id: 'database',
        label: 'Database',
        description: 'Keep your data in your own Postgres',
        advanced: true,
      },
      {
        id: 'custom-apis',
        label: 'Custom APIs',
        description: 'Look up orders, shipments or bookings from your own systems',
        advanced: true,
      },
    ],
  },
  {
    id: 'teams',
    label: 'Teams',
    description: 'Switch teams on or off, add, rename and colour them',
    sections: [],
  },
  {
    id: 'rules',
    label: 'Rules',
    description: 'What happens to a mail when it arrives: spam, urgency, and who gets it',
    sections: [
      {
        id: 'priority',
        label: 'Priority rules',
        description: 'Decide which threads are critical, high, medium, or low',
      },
      {
        id: 'routing',
        label: 'Routing rules',
        description: 'Route threads to teams by subject, sender, or header',
      },
      {
        id: 'spam',
        label: 'Spam rules',
        description: 'Filter spam and unwanted messages',
        advanced: true,
      },
      {
        id: 'detection',
        label: 'Detection rules',
        description: 'Identify legitimate messages',
        advanced: true,
      },
      {
        id: 'routing-skills',
        label: 'Routing skills',
        description: 'Skill keys for auto-assignment',
        advanced: true,
      },
    ],
  },
  {
    id: 'replies',
    label: 'Replies',
    description: 'What Odly sends or offers as a reply: automatic replies, bot texts and templates',
    sections: [
      {
        id: 'auto-reply',
        label: 'Automatic replies',
        description:
          'Keyword rules and AI replies sent by email without an agent — workspace default and per-team overrides',
      },
      {
        id: 'bot-texts',
        label: 'Bot texts',
        description:
          'What the chat says when it declines, offers a hand-over, has no answer or is unsure',
      },
      {
        id: 'templates',
        label: 'Reply templates',
        description: 'Saved replies for a thread’s or a ticket’s reply box',
      },
      {
        id: 'lead-qualification',
        label: 'Lead qualification',
        description: 'Have the AI qualify leads for the teams you choose',
        advanced: true,
      },
    ],
  },
  {
    id: 'ai',
    label: 'AI',
    description: 'Which AI runs, what it knows, what it may spend and how it learns',
    sections: [
      {
        id: 'learning',
        label: 'Learning activity',
        description:
          'What the learning engine found and changed. Each suggestion is decided where it applies.',
      },
      {
        id: 'documentation',
        label: 'Knowledge documents',
        description: 'Documents and Confluence pages the AI answers from',
      },
      {
        id: 'ai-providers',
        label: 'AI providers',
        description: 'Our AI or your own keys, and which models are used',
      },
      {
        id: 'ai-usage',
        label: 'AI budget',
        description: 'AI budget per billing period and bulk processing',
      },
      {
        id: 'automatic-actions',
        label: 'Automatic actions',
        description:
          'What the learning engine may change by itself — Off, Shadow or Automatic per action',
        advanced: true,
      },
      {
        id: 'learning-trust',
        label: 'Learning trust',
        description: 'Control how aggressively the engine auto-acts',
        advanced: true,
      },
      {
        id: 'prompts',
        label: 'AI prompts',
        description: 'The prompt templates the AI is given',
        advanced: true,
      },
    ],
  },
  {
    id: 'notifications',
    label: 'Workspace notifications',
    description: 'Who is told about what: Slack, and what each role is notified about',
    sections: [
      {
        id: 'slack',
        label: 'Slack',
        description: 'Send new work and workspace problems to Slack',
      },
      {
        id: 'notification-roles',
        label: 'Defaults by role',
        description: 'What each role is notified about by default, and what is locked',
      },
    ],
  },
  {
    id: 'sign-in',
    label: 'Sign-in',
    description: 'How members sign in: two-factor policy, single sign-on and user provisioning',
    sections: [
      {
        id: 'security',
        label: 'Two-factor policy',
        description: 'Require two-factor authentication for everyone in this workspace',
      },
      {
        id: 'sso',
        label: 'SSO',
        description: 'Single sign-on (OIDC) for your workspace',
        advanced: true,
      },
      {
        id: 'scim',
        label: 'SCIM',
        description: 'Provision members and map groups from your identity provider',
        advanced: true,
      },
    ],
  },
  {
    id: 'system',
    label: 'System',
    description: 'Cleanup, recovery, and system operations',
    sections: [
      {
        id: 'cleanup',
        label: 'Cleanup',
        description: 'Queues, data cleanup, and nuclear options',
      },
      {
        id: 'deleted',
        label: 'Deleted threads',
        description: 'Recover soft-deleted threads',
      },
      {
        id: 'orphaned',
        label: 'Orphaned outbound',
        description: 'Outbound messages with no threaded parent',
      },
    ],
  },
];

/** A tab by its id. Throws on an id that is not in the list: a typo must not render an empty tab. */
export const settingsTabInfo = (tabId: string): SettingsTabInfo => {
  const tab = SETTINGS_TABS_INFO.find((entry) => entry.id === tabId);
  if (!tab) throw new Error(`No Settings tab "${tabId}"`);
  return tab;
};

/** A section by its tab and id, typed with the caller's own id union. */
export const settingsSectionInfo = <Id extends string>(
  tabId: string,
  sectionId: Id
): SettingsSectionInfo<Id> => {
  const section = settingsTabInfo(tabId).sections.find((entry) => entry.id === sectionId);
  if (!section) throw new Error(`No Settings section "${tabId}/${sectionId}"`);
  return section as SettingsSectionInfo<Id>;
};

/** The address of a tab or section: `/settings#rules/spam`. */
export const settingsPath = (tabId: string, sectionId?: string): string => {
  const tab = settingsTabInfo(tabId);
  return sectionId
    ? `/settings#${tab.id}/${settingsSectionInfo(tabId, sectionId).id}`
    : `/settings#${tab.id}`;
};

/**
 * A place in Settings as a person reads it: "Settings › Rules › Spam Rules". Every text that tells
 * someone where to go uses this, so a moved or renamed section changes the texts with it.
 */
export const settingsPathText = (tabId: string, sectionId?: string): string => {
  const parts = ['Settings', settingsTabInfo(tabId).label];
  if (sectionId) parts.push(settingsSectionInfo(tabId, sectionId).label);
  return parts.join(' › ');
};

/**
 * Addresses from before Settings was regrouped, and where each lands now. Old links live on in
 * emails, bookmarks, stored notifications and backend texts, so an entry here is never removed.
 * Keys and values are `<tab>` or `<tab>/<section>`.
 */
export const SETTINGS_MOVED: Readonly<Record<string, string>> = {
  'ai/auto-reply': 'replies/auto-reply',
  'ai/bot-texts': 'replies/bot-texts',
  'ai/lead-qualification': 'replies/lead-qualification',
  'rules/templates': 'replies/templates',
  'integrations/ai-providers': 'ai/ai-providers',
  'organization/ai-usage': 'ai/ai-usage',
  'organization/routing-skills': 'rules/routing-skills',
  'organization/security': 'sign-in/security',
  'organization/notification-roles': 'notifications/notification-roles',
  sso: 'sign-in/sso',
  scim: 'sign-in/scim',
};

/** Where an address lands now: the moved place when it has one, else the address itself. */
export const currentSettingsPlace = (
  tabId: string,
  sectionId: string
): { tabId: string; sectionId: string; moved: boolean } => {
  const target = SETTINGS_MOVED[sectionId ? `${tabId}/${sectionId}` : tabId];
  if (!target) return { tabId, sectionId, moved: false };
  const [nextTab, ...rest] = target.split('/');
  return { tabId: nextTab, sectionId: rest.join('/'), moved: true };
};
