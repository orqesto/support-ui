import { useCallback, useEffect, useMemo, useState } from 'react';
import { BrainCog } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { DocumentationSettings } from './DocumentationSettings';
import {
  ConfluenceCatalogSection,
  KbAutoActionsPanel,
  KnowledgeMarketsSection,
  useAutoActionsAvailable,
} from '@/features/kb';
import { LearningNotificationsInbox } from './LearningNotificationsInbox';
import { LearningEvidenceCard } from './LearningEvidenceCard';
import { LearningSuggestionsSettings } from './LearningSuggestionsSettings';
import { LearningTrustSettings } from './LearningTrustSettings';
import { PromptsSettings } from './PromptsSettings';
import { Tabs } from '@/components/ui/Tabs';
import { usePermissions } from '@/hooks/usePermissions';
import { SUGGESTION_DOMAIN_PERMISSIONS } from '@/lib/learningSuggestionPermissions';
import { Permission } from '@/types/roles';
import { firstVisibleId, useShowAdvanced, visibleSections } from '@/features/settings/advanced';
import { AdvancedToggle } from './AdvancedToggle';
import { settingsSectionInfo } from '@/lib/settingsMap';

type AISection =
  | 'prompts'
  | 'auto-reply'
  | 'bot-texts'
  | 'lead-qualification'
  | 'learning'
  | 'automatic-actions'
  | 'documentation'
  | 'learning-trust';

type SectionDef = {
  id: AISection;
  label: string;
  description: string;
  adminOnly?: boolean;
  /** Visible to whoever holds MANAGE_AI_PROMPTS (the backend refuses everyone else). */
  needsAiPrompts?: boolean;
  /** Visible to anyone who can act on at least one suggestion domain, not just admins. */
  needsAnyLearningPermission?: boolean;
  /**
   * Visible to a KB manager (MANAGE_KNOWLEDGE_BASE), and only once the backend has answered that
   * the Automatic actions routes exist: the FE reaches production on merge, the backend on a tag.
   */
  needsKbAutoActions?: boolean;
  /** Behind "Show advanced settings" (settings simplification, 2026-11-23). */
  advanced?: boolean;
};

const ALL_SECTIONS: SectionDef[] = [
  settingsSectionInfo<AISection>('ai', 'prompts'),
  // Operational engine view: pending suggestions (need my action) stacked over
  // recent auto-actions (already fired, may want to undo). Trust stays its own
  // section because it's set-and-forget configuration, not daily activity.
  // Not adminOnly: a moderator may act on suggestions in the domains they already manage
  // (see lib/learningSuggestionPermissions.ts). Gated below on holding ANY of those permissions.
  { ...settingsSectionInfo<AISection>('ai', 'learning'), needsAnyLearningPermission: true },
  // Was the page /knowledge-base/automatic (and a sidebar item) until 2026-10-22; that address
  // redirects here.
  { ...settingsSectionInfo<AISection>('ai', 'automatic-actions'), needsKbAutoActions: true },
  // Was the Knowledge Base page's Documentation tab until KB engine Stage 1;
  // `/knowledge-base#documentation` redirects here.
  settingsSectionInfo<AISection>('ai', 'documentation'),
  { ...settingsSectionInfo<AISection>('ai', 'learning-trust'), adminOnly: true },
];

type AIConfigSettingsProps = {
  /** Sub-section id parsed from the parent's hash (already query-stripped by
   *  SettingsPage). When matches a section the current user is allowed to see,
   *  it becomes the initial tab — closes the deep-link loop
   *  (e.g. `/settings#ai/learning` opens straight on Learning activity). */
  section?: string;
};

const DEFAULT_AI_SECTION: AISection = 'prompts';

export const AIConfigSettings = ({ section }: AIConfigSettingsProps = {}) => {
  const { isOrgAdmin, hasAnyPermission, hasPermission } = usePermissions();
  const canReviewSuggestions = hasAnyPermission(Object.values(SUGGESTION_DOMAIN_PERMISSIONS));
  const autoActionsAvailable = useAutoActionsAvailable(
    hasPermission(Permission.MANAGE_KNOWLEDGE_BASE)
  );
  const sections = useMemo(
    () =>
      ALL_SECTIONS.filter((sect) => {
        if (sect.adminOnly) return isOrgAdmin;
        // Learning activity: visible to anyone who can act on at least one domain. An admin always
        // qualifies (they hold every permission); a moderator qualifies through routing/spam/etc.
        if (sect.needsAnyLearningPermission) return isOrgAdmin || canReviewSuggestions;
        // The hook answers false without MANAGE_KNOWLEDGE_BASE (and never asks the backend).
        if (sect.needsKbAutoActions) return autoActionsAvailable;
        return true;
      }),
    [isOrgAdmin, canReviewSuggestions, autoActionsAvailable, hasPermission]
  );
  // Section is valid only when it's in the VISIBLE list (after the filter above). Without that
  // check, someone deep-linking to `#ai/learning` without the permission for any suggestion
  // domain would render a panel whose every action they'd be refused (BE returns empty, so no
  // real data leak — just a confusing UI state).
  const [showAdvanced] = useShowAdvanced();
  // A section a link asks for stays visible even when Advanced hides it.
  const shown = useMemo(
    () => visibleSections(sections, showAdvanced, section),
    [sections, showAdvanced, section]
  );
  const visibleIds = useMemo(() => shown.map((sect) => sect.id), [shown]);
  const initialSection =
    section && (visibleIds as string[]).includes(section)
      ? (section as AISection)
      : DEFAULT_AI_SECTION;
  const [selected, setActive] = useState<AISection>(initialSection);
  // Clamp at render: the open section is always one that is shown.
  const active: AISection = (visibleIds as string[]).includes(selected)
    ? selected
    : ((firstVisibleId(shown, DEFAULT_AI_SECTION) ?? DEFAULT_AI_SECTION) as AISection);
  const navigate = useNavigate();
  // Shared KB revision: the Confluence catalog and the Documentation list are separate
  // components over an overlapping doc set, so a mutation in one bumps this to make the
  // other re-fetch (Process adds a doc → list refreshes; Remove/Delete → both refresh).
  const [kbVersion, setKbVersion] = useState(0);
  const bumpKb = useCallback(() => setKbVersion((version) => version + 1), []);

  // Sync local state when the URL changes externally (browser back/forward,
  // an in-app link landing on `/settings#ai/learning`, etc). Visibility filter
  // inline so the effect closes over stable values (visibleIds is stable for
  // a given isOrgAdmin) and doesn't re-fire each render.
  useEffect(() => {
    if (!section) return;
    if ((visibleIds as string[]).includes(section)) {
      setActive(section as AISection);
    }
    // visibleIds is derived from sections (memoized on isOrgAdmin) — safe dep.
  }, [section, visibleIds]);

  const goToSection = (next: AISection) => {
    setActive(next);
    void navigate(`#ai/${next}`, { replace: true });
  };

  // From the toggle only: leave a section that Advanced just hid.
  const onTurnOff = () => {
    // Only a section that Advanced off now hides is left; one still shown keeps your place.
    if (visibleSections(sections, false).some((sect) => sect.id === active)) return;
    const target = (firstVisibleId(visibleSections(sections, false), DEFAULT_AI_SECTION) ??
      DEFAULT_AI_SECTION) as AISection;
    setActive(target);
    void navigate(`#ai/${target}`, { replace: true });
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display flex gap-2 items-center text-xl font-semibold">
          <BrainCog className="w-5 h-5" />
          AI Configuration
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Which AI runs, what it knows, and how it learns
        </p>
        <AdvancedToggle onTurnOff={onTurnOff} />
      </div>

      <Tabs<AISection>
        tabs={shown.map((sect) => ({
          id: sect.id,
          label: sect.label,
          description: sect.description,
        }))}
        activeTab={active}
        onTabChange={goToSection}
        variant="simple"
        showIcons={false}
      >
        {active === 'prompts' && <PromptsSettings />}
        {active === 'learning' && (
          <div className="space-y-6">
            {/* Above the suggestion list on purpose: the first question anyone asks
                here is "is it learning?", and an empty list answers it ambiguously —
                no suggestions can mean no signal, or signal that produced nothing. */}
            <LearningEvidenceCard />
            <LearningSuggestionsSettings />
            <LearningNotificationsInbox />
          </div>
        )}
        {active === 'automatic-actions' && <KbAutoActionsPanel />}
        {active === 'documentation' && (
          <div className="space-y-6">
            <ConfluenceCatalogSection refreshSignal={kbVersion} onKbChange={bumpKb} />
            <KnowledgeMarketsSection refreshSignal={kbVersion} />
            <DocumentationSettings refreshSignal={kbVersion} onKbChange={bumpKb} />
          </div>
        )}
        {active === 'learning-trust' && <LearningTrustSettings />}
      </Tabs>
    </div>
  );
};
