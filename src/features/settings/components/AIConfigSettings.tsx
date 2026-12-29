import { HipaaOffNote } from '@/components/shared/HipaaOffNote';
import { useHipaaMode } from '@/hooks/useHipaaMode';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { BrainCog, Lock } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { AutoReplyConfiguration } from './AutoReplyConfiguration';
import { BotTextsSection } from './BotTextsSection';
import { AiDraftsSettings } from './AiDraftsSettings';
import { DocumentationSettings } from './DocumentationSettings';
import {
  ConfluenceCatalogSection,
  KbAutoActionsPanel,
  KnowledgeMarketsSection,
  useAutoActionsAvailable,
} from '@/features/kb';
import { LeadQualificationSection } from './LeadQualificationSection';
import { LearningNotificationsInbox } from './LearningNotificationsInbox';
import { LearningEvidenceCard } from './LearningEvidenceCard';
import { LearningSuggestionsSettings } from './LearningSuggestionsSettings';
import { LearningTrustSettings } from './LearningTrustSettings';
import { PromptsSettings } from './PromptsSettings';
import { AlertDialog } from '@/components/ui/AlertDialog';
import { Button } from '@/components/ui/Button';
import { Tabs } from '@/components/ui/Tabs';
import { usePermissions } from '@/hooks/usePermissions';
import { useBackendVersion } from '@/hooks/useBackendVersion';
import { apiClient } from '@/lib/api-client';
import { SUGGESTION_DOMAIN_PERMISSIONS } from '@/lib/learningSuggestionPermissions';
import { Permission } from '@/types/roles';
import { firstVisibleId, useShowAdvanced, visibleSections } from '@/features/settings/advanced';
import { AdvancedToggle } from './AdvancedToggle';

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
  { id: 'prompts', label: 'AI Prompts', description: 'Customize AI prompt templates' },
  { id: 'auto-reply', label: 'Automatic replies', description: 'Keyword rules and AI replies sent by email without an agent — workspace default and per-team overrides' },
  { id: 'bot-texts', label: 'Bot texts', description: 'What the chat says when it declines, offers a hand-over, has no answer or is unsure', needsAiPrompts: true },
  { id: 'lead-qualification', label: 'Lead Qualification', description: 'Configure AI lead qualification for any team', advanced: true },
  // Operational engine view: pending suggestions (need my action) stacked over
  // recent auto-actions (already fired, may want to undo). Trust stays its own
  // section because it's set-and-forget configuration, not daily activity.
  // Not adminOnly: a moderator may act on suggestions in the domains they already manage
  // (see lib/learningSuggestionPermissions.ts). Gated below on holding ANY of those permissions.
  { id: 'learning', label: 'Learning activity', description: 'What the learning engine found and changed. Each suggestion is decided where it applies.', needsAnyLearningPermission: true },
  // Was the page /knowledge-base/automatic (and a sidebar item) until 2026-10-22; that address
  // redirects here.
  { id: 'automatic-actions', label: 'Automatic actions', description: 'What the learning engine may change by itself — Off, Shadow or Automatic per action', needsKbAutoActions: true, advanced: true },
  // Was the Knowledge Base page's Documentation tab until KB engine Stage 1;
  // `/knowledge-base#documentation` redirects here.
  { id: 'documentation', label: 'Documentation', description: 'Documents and Confluence pages the AI answers from' },
  { id: 'learning-trust', label: 'Learning Trust', description: 'Control how aggressively the engine auto-acts', adminOnly: true, advanced: true },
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
  const hipaaMode = useHipaaMode();
  const { isOrgAdmin, hasAnyPermission, hasPermission } = usePermissions();
  const { data: backendVersion } = useBackendVersion();
  // When no billing provider is configured, plans are assigned by an admin, not
  // purchased — so the paywall drops the "Upgrade to Enterprise" / pricing CTA
  // and just states the feature isn't in the current plan.
  const billingEnabled = backendVersion?.billingEnabled ?? false;
  const canReviewSuggestions = hasAnyPermission(Object.values(SUGGESTION_DOMAIN_PERMISSIONS));
  const autoActionsAvailable = useAutoActionsAvailable(
    hasPermission(Permission.MANAGE_KNOWLEDGE_BASE)
  );
  const sections = useMemo(
    () =>
      ALL_SECTIONS.filter((sect) => {
        if (sect.adminOnly) return isOrgAdmin;
        if (sect.needsAiPrompts) return hasPermission(Permission.MANAGE_AI_PROMPTS);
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
  const [hasLeadQualification, setHasLeadQualification] = useState<boolean | null>(null);
  const [alertDialog, setAlertDialog] = useState<{
    open: boolean;
    title: string;
    description: string;
    variant: 'success' | 'error' | 'warning' | 'info';
  }>({ open: false, title: '', description: '', variant: 'info' });
  const navigate = useNavigate();
  // Shared KB revision: the Confluence catalog and the Documentation list are separate
  // components over an overlapping doc set, so a mutation in one bumps this to make the
  // other re-fetch (Process adds a doc → list refreshes; Remove/Delete → both refresh).
  const [kbVersion, setKbVersion] = useState(0);
  const bumpKb = useCallback(() => setKbVersion((version) => version + 1), []);

  useEffect(() => {
    apiClient
      .get<{ success: boolean; data: { plan: { features: Record<string, boolean> } } }>(
        '/api/subscriptions/current'
      )
      .then((res) => setHasLeadQualification(res.data.data.plan.features.leadQualification === true))
      .catch(() => setHasLeadQualification(false));
  }, []);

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
          Configure AI behavior, prompt templates, and lead qualification
        </p>
        <AdvancedToggle onTurnOff={onTurnOff} />
      </div>

      <AiDraftsSettings />

      <Tabs<AISection>
        tabs={shown.map((sect) => ({ id: sect.id, label: sect.label, description: sect.description }))}
        activeTab={active}
        onTabChange={goToSection}
        variant="simple"
        showIcons={false}
      >
        {active === 'prompts' && <PromptsSettings />}
        {active === 'auto-reply' && <AutoReplyConfiguration onShowAlert={setAlertDialog} />}
        {active === 'bot-texts' && <BotTextsSection />}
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
            {hipaaMode ? (
              <HipaaOffNote what="Confluence" detail="Pages already added stay readable." />
            ) : (
              <ConfluenceCatalogSection refreshSignal={kbVersion} onKbChange={bumpKb} />
            )}
            <KnowledgeMarketsSection refreshSignal={kbVersion} />
            <DocumentationSettings refreshSignal={kbVersion} onKbChange={bumpKb} />
          </div>
        )}
        {active === 'learning-trust' && <LearningTrustSettings />}
        {active === 'lead-qualification' && (
          hasLeadQualification === false ? (
            <div className="flex flex-col items-center justify-center py-12 text-center gap-4">
              <Lock className="w-10 h-10 text-muted-foreground" />
              <div>
                <p className="font-semibold">Lead Qualification not included in your plan</p>
                <p className="text-sm text-muted-foreground mt-1">
                  {billingEnabled
                    ? 'Upgrade to Enterprise or Admin plan to access AI Lead Qualification.'
                    : 'AI Lead Qualification isn’t enabled for your plan. Contact your administrator to enable it.'}
                </p>
              </div>
              {billingEnabled && (
                <Button onClick={() => navigate('/pricing')}>View Plans</Button>
              )}
            </div>
          ) : hasLeadQualification === true ? (
            <LeadQualificationSection />
          ) : null
        )}
      </Tabs>

      <AlertDialog
        open={alertDialog.open}
        onOpenChange={(open) => setAlertDialog({ ...alertDialog, open })}
        title={alertDialog.title}
        description={alertDialog.description}
        variant={alertDialog.variant}
      />
    </div>
  );
};
