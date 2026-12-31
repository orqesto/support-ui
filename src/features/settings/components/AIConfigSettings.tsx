import { HipaaOffNote } from '@/components/shared/HipaaOffNote';
import { useHipaaMode } from '@/hooks/useHipaaMode';
import { useCallback, useState } from 'react';
import { AIProvidersSettings } from './AIProvidersSettings';
import { AiDraftsOffNotice } from './AiDraftsOffNotice';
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
import { SettingsSections } from './SettingsSections';
import { WorkspaceAiUsage } from './WorkspaceAiUsage';
import { usePermissions } from '@/hooks/usePermissions';
import { SUGGESTION_DOMAIN_PERMISSIONS } from '@/lib/learningSuggestionPermissions';
import { Permission } from '@/types/roles';

type AIConfigSettingsProps = {
  /** Section id from the address (`/settings#ai/learning`), already stripped of any query. */
  section?: string;
};

/**
 * Settings › AI: which AI runs, what it knows, what it may spend and how it learns.
 *
 * AI providers came from Integrations and the AI budget from Workspace (2026-12-31); what Odly
 * sends as a reply left for the Replies tab. Each section keeps the rule it had, so the checks
 * that used to be a tab's are per section here:
 * - the AI sections need VIEW_AI_SETTINGS (this tab's old gate);
 * - AI providers needs VIEW_INTEGRATIONS (its old tab) and MANAGE_INTEGRATIONS;
 * - the AI budget needs VIEW_ORGANIZATION_SETTINGS (its old tab) and a workspace or global admin.
 * The tab shows to anyone who may see at least one (see SettingsPage).
 */
export const AIConfigSettings = ({ section }: AIConfigSettingsProps = {}) => {
  const hipaaMode = useHipaaMode();
  const { isAdmin, isOrgAdmin, hasAnyPermission, hasPermission } = usePermissions();
  const canViewAi = hasPermission(Permission.VIEW_AI_SETTINGS);
  // Learning activity: anyone who can act on at least one suggestion domain. An admin always
  // qualifies; a moderator qualifies through routing, spam and the like.
  const canReviewSuggestions =
    isOrgAdmin || hasAnyPermission(Object.values(SUGGESTION_DOMAIN_PERMISSIONS));
  // The hook answers false without MANAGE_KNOWLEDGE_BASE (and never asks the backend); with it,
  // only once the backend has shown that the Automatic actions routes exist.
  const autoActionsAvailable = useAutoActionsAvailable(
    canViewAi && hasPermission(Permission.MANAGE_KNOWLEDGE_BASE)
  );
  // Per-workspace keys an org admin can own; the save endpoints need MANAGE_INTEGRATIONS.
  const canManageProviders =
    hasPermission(Permission.VIEW_INTEGRATIONS) && hasPermission(Permission.MANAGE_INTEGRATIONS);
  // Money is for workspace and platform admins; the budget section is all money.
  const canSeeBudget =
    (isAdmin || isOrgAdmin) && hasPermission(Permission.VIEW_ORGANIZATION_SETTINGS);

  const hidden = (sectionId: string): boolean => {
    if (sectionId === 'ai-providers') return !canManageProviders;
    if (sectionId === 'ai-usage') return !canSeeBudget;
    if (!canViewAi) return true;
    if (sectionId === 'learning') return !canReviewSuggestions;
    if (sectionId === 'automatic-actions') return !autoActionsAvailable;
    if (sectionId === 'learning-trust') return !isOrgAdmin;
    return false;
  };

  // Shared KB revision: the Confluence catalog and the Documentation list are separate
  // components over an overlapping doc set, so a mutation in one bumps this to make the
  // other re-fetch (Process adds a doc → list refreshes; Remove/Delete → both refresh).
  const [kbVersion, setKbVersion] = useState(0);
  const bumpKb = useCallback(() => setKbVersion((version) => version + 1), []);

  return (
    <SettingsSections
      tabId="ai"
      section={section}
      hidden={hidden}
      pinned={canViewAi ? <AiDraftsOffNotice /> : undefined}
    >
      {(active) => (
        <>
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
          {active === 'ai-providers' && (
            <AIProvidersSettings showModeSwitch={isOrgAdmin} showCostRates />
          )}
          {active === 'ai-usage' && <WorkspaceAiUsage />}
          {active === 'automatic-actions' && <KbAutoActionsPanel />}
          {active === 'learning-trust' && <LearningTrustSettings />}
          {active === 'prompts' && <PromptsSettings />}
        </>
      )}
    </SettingsSections>
  );
};
