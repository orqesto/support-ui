import { AlertTriangle, MessageCircle } from 'lucide-react';
import type { AlertState } from '@/features/settings/components/integrations/types';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { type AutoReplyMode } from '@/services/organization.service';
import { AutoReplyRulesSection } from './AutoReplyRulesSection';
import { AutoReplyStartConfirm } from './AutoReplyStartConfirm';
import { FeatureSuggestions } from './FeatureSuggestions';
import {
  NO_TOPICS_TEXT,
  RESTRICTED_TOPICS_HELP,
  RESTRICTED_TOPICS_TITLE,
  TopicsReadOnly,
} from './RestrictedTopicsField';
import { OtherTeamTopics } from './OtherTeamTopics';

// The card's markup. Its state and saves are in useAutoReplySettings.ts, a team's row in
// AutoReplyTeamRow.tsx, the settings' shape and texts in autoReplySettingsModel.ts.
// Unified AI Auto-Reply. Default row at top applies to every dept; per-dept
// rows override individual fields. Same PATCH /api/organizations/auto-reply
// endpoint as before — no BE change.

import {
  DEFAULT_THRESHOLD,
  thresholdSummary,
  MODES,
  teamExceptions,
  extraTopics,
} from './autoReplySettingsModel';
import { useAutoReplySettings } from './useAutoReplySettings';
import { AutoReplyTeamRow } from './AutoReplyTeamRow';
import { AutoReplyWorkspaceRow } from './AutoReplyWorkspaceRow';

// Kept importable from here: suites import these from the component file.
export { SAME_AS_WORKSPACE_NO_CHOICE, CHECK_ONLY_HELP } from './autoReplySettingsModel';

type Props = {
  onShowAlert: (alert: AlertState) => void;
};

export const AutoReplyConfiguration = ({ onShowAlert }: Props) => {
  const card = useAutoReplySettings(onShowAlert);
  const {
    canManage,
    aiDraftsOff,
    departments,
    teamsEnabled,
    activeDepts,
    org,
    perDept,
    newContract,
    loadFailed,
    setLoadAttempt,
    pendingStart,
    setPendingStart,
    loading,
    error,
    setError,
    topicsSupported,
    tempThresholdOrg,
    anyAutoReplyOn,
    orgTopics,
    teamRows,
    otherTopicTeams,
  } = card;

  const rulesSection = (
    <AutoReplyRulesSection
      canManage={canManage}
      autoReplyEnabled={anyAutoReplyOn}
      teamsEnabled={teamsEnabled}
      onShowAlert={onShowAlert}
    />
  );

  if (!canManage) {
    // Old AIAutoReplyCard was visible (read-only) to non-org-admins so they
    // could at least see what was configured. Preserve that visibility with
    // a non-interactive summary instead of hiding the section entirely.
    return (
      <div className="space-y-4">
        <Card>
          <CardHeader>
            <CardTitle className="flex gap-2 items-center">
              <MessageCircle className="w-5 h-5" />
              Automatic email replies
            </CardTitle>
            <p className="mt-1 text-xs text-muted-foreground">
              Default: <strong>{org.autoReplyEnabled ? 'Enabled' : 'Disabled'}</strong>
              {org.autoReplyEnabled &&
                (() => {
                  const differs = thresholdSummary(
                    activeDepts,
                    perDept,
                    org.autoReplyHighConfidenceThreshold ?? DEFAULT_THRESHOLD
                  );
                  return differs === 'Same for every team' ? '' : ` · AI confidence: ${differs}`;
                })()}
              {org.autoReplyEnabled &&
                org.autoReplyMode === 'rules_only' &&
                ' · keyword rules only'}
              {org.autoReplyEnabled &&
                org.autoReplyMode === 'check_only' &&
                ' · check only: nothing is emailed (email only)'}
              . Only workspace admins and moderators can change automatic reply settings.
            </p>
            {topicsSupported && (
              <div className="mt-3 space-y-1">
                <p className="text-xs font-medium">{RESTRICTED_TOPICS_TITLE}</p>
                <p className="text-xs text-muted-foreground">{RESTRICTED_TOPICS_HELP}</p>
                <TopicsReadOnly
                  label={RESTRICTED_TOPICS_TITLE}
                  topics={orgTopics}
                  emptyText={NO_TOPICS_TEXT}
                />
                {activeDepts.map((dept) => {
                  const own = extraTopics(perDept[String(dept.id)]?.restrictedTopics, orgTopics);
                  if (own.length === 0) return null;
                  return (
                    <div key={dept.id} className="flex flex-wrap gap-1 items-center">
                      <span className="text-xs text-muted-foreground">{dept.name} also:</span>
                      <TopicsReadOnly label={`${dept.name} restricted topics`} topics={own} />
                    </div>
                  );
                })}
                <OtherTeamTopics teams={otherTopicTeams(activeDepts)} canChange={false} />
              </div>
            )}
          </CardHeader>
        </Card>
        {rulesSection}
      </div>
    );
  }

  if (loading) {
    return (
      <Card>
        <CardContent className="py-8 text-center text-muted-foreground">
          Loading automatic reply settings…
        </CardContent>
      </Card>
    );
  }

  if (loadFailed) {
    // What is stored is not known: a switch shown as off could be on, the first-enable rule and
    // every team's overrides would be decided from nothing. So nothing is offered but a retry.
    return (
      <Card>
        <CardContent className="py-8 space-y-3 text-center">
          <p role="alert" className="text-sm text-destructive">
            {error ?? 'Failed to load the automatic reply settings.'} Nothing can be changed here
            until they are read.
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              setError(null);
              setLoadAttempt((count) => count + 1);
            }}
          >
            Try again
          </Button>
        </CardContent>
      </Card>
    );
  }

  const orgEnabled = org.autoReplyEnabled ?? false;
  const orgThreshold =
    tempThresholdOrg ?? org.autoReplyHighConfidenceThreshold ?? DEFAULT_THRESHOLD;
  const orgMode: AutoReplyMode = org.autoReplyMode ?? 'all';
  // "Checked, not sent" exists only on a backend that knows it (one that does not would refuse
  // the save); a stored one is always shown.
  const offeredModes = MODES.filter(
    (mode) => mode !== 'check_only' || newContract || orgMode === 'check_only'
  );

  return (
    <div className="space-y-4">
      <AutoReplyStartConfirm
        start={pendingStart?.start ?? null}
        exceptions={teamExceptions(pendingStart?.start.mode, perDept, departments)}
        onClose={() => setPendingStart(null)}
        onConfirm={() => {
          // Once: what was confirmed is taken off before it runs, so a second press finds nothing.
          const confirmed = pendingStart;
          setPendingStart(null);
          confirmed?.apply();
        }}
      />
      <Card>
        <CardHeader>
          <CardTitle className="flex gap-2 items-center">
            <MessageCircle className="w-5 h-5" />
            Automatic email replies
          </CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">
            Sends email replies without an agent: your keyword rules (canned replies) and AI answers
            from the knowledge base. It does not control the Telegram bot, the chat widget or the
            receipt confirmation. Every automatic reply is checked before it is sent; one that fails
            a check is held for a person.
            {teamsEnabled
              ? ' The Default row applies to every team. A team row uses the default unless overridden.'
              : ''}
          </p>
        </CardHeader>
        <CardContent>
          <div className="mb-4 empty:hidden">
            <FeatureSuggestions
              domains={['auto_reply']}
              title="Suggestions"
              description="Changes the engine suggests to when the AI replies on its own."
            />
          </div>
          {/* The settings below are kept, not cleared: they apply again the moment drafts are
            switched back on. So say plainly that nothing here sends while they are off. */}
          {aiDraftsOff && (
            <Alert variant="warning" className="mb-4">
              AI drafts are switched off for this workspace, so the AI sends no reply of its own —
              whatever is set below. Keyword rules with a plain prepared reply still send; rules
              that add a knowledge base answer (&quot;Template + KB&quot;) do not. These settings
              apply again when AI drafts are switched back on. The receipt confirmation (&quot;we
              got your message&quot;) is not AI-written and still goes out.
            </Alert>
          )}
          {error && (
            <div className="flex gap-2 items-start px-3 py-2 mb-4 text-sm text-destructive rounded-md border border-destructive-line bg-destructive-muted">
              <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="rounded-md border divide-y">
            {/* Default row */}
            <AutoReplyWorkspaceRow
              card={card}
              orgEnabled={orgEnabled}
              orgThreshold={orgThreshold}
              orgMode={orgMode}
              offeredModes={offeredModes}
            />

            {/* Team rows */}
            {teamsEnabled && activeDepts.length === 0 && (
              <div className="px-3 py-3 text-xs text-muted-foreground">
                No active teams configured.
              </div>
            )}
            {teamRows.map((dept) => (
              <AutoReplyTeamRow
                key={dept.id}
                dept={dept}
                card={card}
                orgEnabled={orgEnabled}
                orgThreshold={orgThreshold}
                orgMode={orgMode}
                offeredModes={offeredModes}
              />
            ))}
          </div>
        </CardContent>
      </Card>
      {rulesSection}
    </div>
  );
};
