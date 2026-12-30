import { AlertTriangle, MessageCircle, Plus, X } from 'lucide-react';
import type { AlertState } from '@/features/settings/components/integrations/types';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Disclosure } from '@/components/ui/Disclosure';
import { Toggle } from '@/components/ui/Toggle';
import { type AutoReplyMode } from '@/services/organization.service';
import { AutoReplyRulesSection } from './AutoReplyRulesSection';
import { AutoReplyStartConfirm, RULE_MEANING_NOTE } from './AutoReplyStartConfirm';
import { FeatureSuggestions } from './FeatureSuggestions';
import {
  DEFAULTS_NOTE,
  NO_TOPICS_TEXT,
  RESTRICTED_TOPICS_ALSO,
  RESTRICTED_TOPICS_HELP,
  RESTRICTED_TOPICS_TITLE,
  RestrictedTopicsField,
  TopicsReadOnly,
} from './RestrictedTopicsField';
import { HoldRepliesSection } from './HoldRepliesSection';
import { OtherTeamTopics, TOPICS_ADMIN_ONLY } from './OtherTeamTopics';
import { PARTIAL_ANSWER_TITLE, PartialAnswerChoice } from './PartialAnswerChoice';

/* eslint-disable max-lines -- what is left is the card's markup (the workspace row and the team
   rows); its state and saves are in useAutoReplySettings.ts. Splitting the rows is the next step. */
// Unified AI Auto-Reply. Default row at top applies to every dept; per-dept
// rows override individual fields. Same PATCH /api/organizations/auto-reply
// endpoint as before — no BE change.

import {
  DEFAULT_THRESHOLD,
  DEPT_MIN_THRESHOLD,
  DEPT_MAX_THRESHOLD,
  MAX_ESCALATION_PHRASES,
  formatThreshold,
  comparedWithWorkspace,
  thresholdSummary,
  MODE_LABEL,
  MODES,
  SAME_AS_WORKSPACE_NO_CHOICE,
  MODE_HELP,
  CHECK_ONLY_HELP,
  INHERITED_AI_OPTIONS_NOTE,
  RULES_ONLY_NOTE,
  teamExceptions,
  overridesDefault,
  RESET_KEEPS_TOPICS,
  extraTopics,
  teamAlsoApplies,
  pillClass,
} from './autoReplySettingsModel';
import { useAutoReplySettings } from './useAutoReplySettings';

// Kept importable from here: suites import these from the component file.
export { SAME_AS_WORKSPACE_NO_CHOICE, CHECK_ONLY_HELP } from './autoReplySettingsModel';

type Props = {
  onShowAlert: (alert: AlertState) => void;
};

export const AutoReplyConfiguration = ({ onShowAlert }: Props) => {
  const {
    canManage,
    canChangeTopics,
    aiDraftsOff,
    departments,
    teamsEnabled,
    activeDepts,
    org,
    perDept,
    modeStored,
    newContract,
    loadFailed,
    setLoadAttempt,
    pendingStart,
    setPendingStart,
    loading,
    saving,
    error,
    setError,
    phraseDrafts,
    setPhraseDrafts,
    topicsSupported,
    doseRuleSupported,
    holdPhrasesSupported,
    tempThresholdOrg,
    setTempThresholdOrg,
    tempThresholdDept,
    setTempThresholdDept,
    saveOrg,
    updateDept,
    changeTopics,
    commitOrgThreshold,
    commitDeptThreshold,
    changeTeamSending,
    setDeptPartialAnswer,
    resetDept,
    anyAutoReplyOn,
    orgTopics,
    teamRows,
    otherTopicTeams,
  } = useAutoReplySettings(onShowAlert);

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
  const orgRequestMissing = org.autoReplyRequestMissingInfo ?? true;
  const orgSuggest = org.autoReplySuggestSolutions ?? true;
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
            <div className="bg-muted/30">
              <div className="flex justify-between items-center px-3 py-2.5">
                <div className="flex gap-2 items-center min-w-0">
                  <span className="text-sm font-semibold">Default</span>
                  <span className="text-xs text-muted-foreground">
                    · applies to every team unless overridden
                  </span>
                </div>
                <div className="flex gap-3 items-center shrink-0">
                  <span
                    className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${
                      orgEnabled ? 'bg-success/10 text-success' : 'bg-muted text-muted-foreground'
                    }`}
                  >
                    {orgEnabled ? 'On' : 'Off'}
                  </span>
                </div>
              </div>
              <div className="px-3 pt-1 pb-3 space-y-3 bg-background">
                <div className="flex justify-between items-center pt-2">
                  <div>
                    <p className="text-sm font-medium">Automatic email replies</p>
                    <p className="text-xs text-muted-foreground">
                      Off: no keyword rule and no AI reply is emailed. Each team can override below.
                      A mailbox can also be switched off on its card in Integrations.
                    </p>
                  </div>
                  <Toggle
                    checked={orgEnabled}
                    disabled={saving.org === true}
                    onChange={(next) => {
                      // Off is immediate. On is confirmed first, naming what starts sending and
                      // from which mailboxes; the first time it is keyword rules only.
                      if (!next) void saveOrg({ enabled: false });
                      else if (modeStored)
                        setPendingStart({
                          start: { kind: 'again', mode: orgMode },
                          // With the choice the dialog named: what is stored may have changed.
                          apply: () => void saveOrg({ enabled: true, mode: orgMode }),
                        });
                      else
                        setPendingStart({
                          start: { kind: 'first', mode: 'rules_only' },
                          apply: () => void saveOrg({ enabled: true, mode: 'rules_only' }),
                        });
                    }}
                  />
                </div>

                {orgEnabled && (
                  <>
                    <div className="pt-3 space-y-2 border-t">
                      <p id="org-auto-reply-mode" className="text-sm font-medium">
                        What replies on its own
                      </p>
                      <div
                        role="group"
                        aria-labelledby="org-auto-reply-mode"
                        className="flex flex-wrap gap-2"
                      >
                        {offeredModes.map((mode) => (
                          <Button
                            key={mode}
                            type="button"
                            size="sm"
                            variant={orgMode === mode ? 'primary' : 'outline'}
                            aria-pressed={orgMode === mode}
                            disabled={saving.org === true}
                            onClick={() => {
                              if (orgMode === mode) return;
                              // The AI starting to send on its own is confirmed first.
                              // …and so is a rule's knowledge base answer starting to send
                              // (out of "checked, not sent" into "keyword rules only").
                              const kind =
                                mode === 'all'
                                  ? 'ai'
                                  : orgMode === 'check_only' && mode === 'rules_only'
                                    ? 'kb'
                                    : null;
                              if (kind)
                                setPendingStart({
                                  start: { kind, mode, from: orgMode },
                                  apply: () => void saveOrg({ mode }),
                                });
                              else void saveOrg({ mode });
                            }}
                          >
                            {MODE_LABEL[mode]}
                          </Button>
                        ))}
                      </div>
                      <p className="text-xs text-muted-foreground">{MODE_HELP}</p>
                      {newContract && (
                        <p className="text-xs text-muted-foreground">{RULE_MEANING_NOTE}</p>
                      )}
                      {newContract && (
                        <p className="text-xs text-muted-foreground">{CHECK_ONLY_HELP}</p>
                      )}
                    </div>
                    <div className="pt-3 space-y-2 border-t">
                      <p className="text-sm font-medium">{PARTIAL_ANSWER_TITLE}</p>
                      <PartialAnswerChoice
                        groupLabel={PARTIAL_ANSWER_TITLE}
                        value={org.autoReplyPartialAnswer ?? 'hand_to_agent'}
                        onChange={(value) => {
                          if (value) void saveOrg({ partialAnswer: value });
                        }}
                        disabled={saving.org === true}
                      />
                    </div>
                    {orgMode === 'rules_only' && (
                      <p className="pt-3 text-xs border-t text-warning">{RULES_ONLY_NOTE}</p>
                    )}
                  </>
                )}

                {/* The AI options below are the ones every team inherits — a team switched on by
                  its own override included. Shown while auto-reply is on anywhere: with the
                  workspace default off and one team on, they were hidden yet still applied. */}
                {anyAutoReplyOn && (
                  <>
                    {!orgEnabled && (
                      <p className="pt-3 text-xs border-t text-muted-foreground">
                        {INHERITED_AI_OPTIONS_NOTE}
                      </p>
                    )}
                    <div className="flex justify-between items-center pt-3 border-t">
                      <div>
                        <p className="text-sm font-medium">Request missing info</p>
                        <p className="text-xs text-muted-foreground">
                          The AI emails the customer to ask for details when a message is
                          incomplete.
                        </p>
                      </div>
                      <Toggle
                        checked={orgRequestMissing}
                        disabled={saving.org === true}
                        onChange={(next) => void saveOrg({ requestMissingInfo: next })}
                      />
                    </div>
                    <div className="flex justify-between items-center pt-3 border-t">
                      <div>
                        <p className="text-sm font-medium">Suggest solutions</p>
                        <p className="text-xs text-muted-foreground">
                          AI searches the knowledge base and drafts an answer.
                        </p>
                      </div>
                      <Toggle
                        checked={orgSuggest}
                        disabled={saving.org === true}
                        onChange={(next) => void saveOrg({ suggestSolutions: next })}
                      />
                    </div>
                    {orgSuggest && (
                      <div className="pt-3 border-t">
                        <Disclosure
                          title="Advanced"
                          summary={thresholdSummary(teamRows, perDept, orgThreshold)}
                        >
                          <div className="space-y-2">
                            <div className="flex justify-between items-center">
                              <label htmlFor="org-threshold" className="text-sm font-medium">
                                AI reply confidence
                              </label>
                              <span className="text-sm font-medium text-foreground">
                                {formatThreshold(orgThreshold)}
                              </span>
                            </div>
                            <input
                              id="org-threshold"
                              type="range"
                              min={70}
                              max={100}
                              step={5}
                              value={Math.round(orgThreshold * 100)}
                              disabled={saving.org === true}
                              onChange={(ev) => setTempThresholdOrg(Number(ev.target.value) / 100)}
                              // Saved when the change ENDS, by any input: the pointer let go (mouse,
                              // touch, pen), an arrow/Home/End key let go, or focus leaving. Only
                              // mouse/touch saved before — a keyboard change showed the new value
                              // and the server kept the old one.
                              onPointerUp={commitOrgThreshold}
                              onKeyUp={commitOrgThreshold}
                              onBlur={commitOrgThreshold}
                              className="w-full h-2 bg-muted rounded-lg appearance-none cursor-pointer accent-primary"
                            />
                            <p className="text-[10px] text-muted-foreground">
                              AI replies only. Below this, the reply is saved as a suggestion for an
                              agent; above it, it is sent only if it passes the checks every
                              automatic reply passes. Keyword rules and the Telegram bot do not use
                              it.
                            </p>
                          </div>
                        </Disclosure>
                      </div>
                    )}
                  </>
                )}
                {/* Not under the switch above: the topics also hold for the Telegram bot. */}
                {topicsSupported && (
                  <div className="pt-3 space-y-2 border-t">
                    <p className="text-sm font-medium">{RESTRICTED_TOPICS_TITLE}</p>
                    <p className="text-xs text-muted-foreground">
                      {RESTRICTED_TOPICS_HELP} {RESTRICTED_TOPICS_ALSO}
                    </p>
                    <p className="text-[10px] text-muted-foreground">{DEFAULTS_NOTE}</p>
                    <p className="text-xs font-medium">Your workspace&apos;s topics</p>
                    {canChangeTopics ? (
                      <RestrictedTopicsField
                        label="Workspace restricted topics"
                        topics={orgTopics}
                        emptyText={NO_TOPICS_TEXT}
                        placeholder='e.g. "refund disputes", "requests from journalists"'
                        disabled={saving.org === true}
                        onAdd={(topic) => changeTopics(null, { add: topic })}
                        onRemove={(topic) => changeTopics(null, { remove: topic })}
                      />
                    ) : (
                      <>
                        <TopicsReadOnly
                          label="Workspace restricted topics"
                          topics={orgTopics}
                          emptyText={NO_TOPICS_TEXT}
                        />
                        <p className="text-xs text-muted-foreground">{TOPICS_ADMIN_ONLY}</p>
                      </>
                    )}
                    <OtherTeamTopics
                      teams={otherTopicTeams(teamRows)}
                      canChange={canChangeTopics}
                      saving={saving}
                      onRemove={(deptId, topic) => void changeTopics(deptId, { remove: topic })}
                    />
                  </div>
                )}
                {/* "Hold automatic replies that contain…" and the built-in amount rule (2026-11-24). */}
                <HoldRepliesSection
                  phrases={holdPhrasesSupported ? (org.autoReplyHoldPhrases ?? []) : null}
                  amountRule={doseRuleSupported ? org.autoReplyDoseRule === true : null}
                  canChange={canChangeTopics}
                  disabled={saving.org === true}
                  onSavePhrases={(holdPhrases) => saveOrg({ holdPhrases })}
                  onSaveAmountRule={(next) => void saveOrg({ doseRule: next })}
                />
              </div>
            </div>

            {/* Team rows */}
            {teamsEnabled && activeDepts.length === 0 && (
              <div className="px-3 py-3 text-xs text-muted-foreground">
                No active teams configured.
              </div>
            )}
            {teamRows.map((dept) => {
              const key = String(dept.id);
              // …and while the workspace's own save is out: what the team inherits is unsettled.
              const isSaving = saving[key] === true || saving.org === true;
              const settings = perDept[key];
              const hasOverride = overridesDefault(settings);
              const overrideEnabled = settings?.autoReplyEnabled;
              const overrideThreshold = settings?.autoReplyHighConfidenceThreshold;
              const overrideRequestMissing = settings?.autoReplyRequestMissingInfo;
              const overrideSuggest = settings?.autoReplySuggestSolutions;
              const overrideMode = settings?.autoReplyMode;
              const effectiveMode = overrideMode ?? orgMode;
              const phrases = settings?.escalationPhrases ?? [];
              // A topic the workspace has too is shown once, in the Default row.
              const teamTopics = extraTopics(settings?.restrictedTopics, orgTopics);
              const sliderThreshold = tempThresholdDept[key] ?? overrideThreshold ?? orgThreshold;

              const summary = (() => {
                // A team that only adds restricted topics overrides nothing of the default.
                if (!hasOverride) return { label: 'Inherits default', tone: 'muted' as const };
                if (overrideEnabled === false)
                  return { label: 'Override: off', tone: 'red' as const };
                if (overrideEnabled === true)
                  return { label: 'Override: on', tone: 'green' as const };
                if (
                  overrideThreshold !== undefined ||
                  overrideRequestMissing !== undefined ||
                  overrideSuggest !== undefined ||
                  overrideMode !== undefined ||
                  settings?.autoReplyPartialAnswer !== undefined ||
                  phrases.length > 0
                ) {
                  return { label: 'Partial override', tone: 'amber' as const };
                }
                return { label: 'Inherits default', tone: 'muted' as const };
              })();

              const summaryClass =
                summary.tone === 'green'
                  ? 'bg-success/10 text-success'
                  : summary.tone === 'red'
                    ? 'bg-destructive/10 text-destructive'
                    : summary.tone === 'amber'
                      ? 'bg-warning/10 text-warning'
                      : 'bg-muted text-muted-foreground';

              return (
                <div key={dept.id}>
                  <div className="flex justify-between items-center px-3 py-2.5">
                    <div className="flex gap-2 items-center min-w-0">
                      <span className="text-sm font-medium truncate">{dept.name}</span>
                      <span className="text-[10px] text-muted-foreground">{dept.slug}</span>
                    </div>
                    <div className="flex gap-3 items-center shrink-0">
                      {isSaving && (
                        <span className="text-[10px] text-muted-foreground">Saving…</span>
                      )}
                      <span
                        className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${summaryClass}`}
                      >
                        {summary.label}
                      </span>
                    </div>
                  </div>
                  <div className="px-3 pt-1 pb-3 space-y-3 bg-muted/10">
                    {/* Override toggle: tri-state via two explicit choices */}
                    <div className="flex flex-wrap gap-2 items-center pt-2">
                      <span className="text-xs text-muted-foreground">
                        Automatic replies for this team:
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={isSaving}
                        onClick={() => changeTeamSending(dept, 'autoReplyEnabled', undefined)}
                        className={`px-2 py-0.5 h-auto text-[10px] rounded-full ${
                          !hasOverride
                            ? 'bg-primary text-primary-foreground border-primary'
                            : 'bg-background hover:bg-muted'
                        }`}
                      >
                        Inherit default {orgEnabled ? '(on)' : '(off)'}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={isSaving}
                        onClick={() => changeTeamSending(dept, 'autoReplyEnabled', true)}
                        className={`px-2 py-0.5 h-auto text-[10px] rounded-full ${
                          overrideEnabled === true
                            ? 'bg-success/15 text-success border-success/40'
                            : 'bg-background hover:bg-muted'
                        }`}
                      >
                        Override: on
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={isSaving}
                        onClick={() => changeTeamSending(dept, 'autoReplyEnabled', false)}
                        className={`px-2 py-0.5 h-auto text-[10px] rounded-full ${
                          overrideEnabled === false
                            ? 'bg-destructive/15 text-destructive border-destructive/40'
                            : 'bg-background hover:bg-muted'
                        }`}
                      >
                        Override: off
                      </Button>
                    </div>

                    {/* Mode: same as the workspace (key absent), or this team's own */}
                    {(overrideEnabled ?? orgEnabled) && (
                      <div className="pt-3 space-y-1 border-t">
                        <div
                          role="group"
                          aria-label={`What replies on its own for ${dept.name}`}
                          className="flex flex-wrap gap-2 items-center"
                        >
                          <span className="text-xs text-muted-foreground">
                            What replies on its own:
                          </span>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            aria-pressed={overrideMode === undefined}
                            disabled={isSaving}
                            onClick={() => changeTeamSending(dept, 'autoReplyMode', undefined)}
                            className={pillClass(overrideMode === undefined)}
                          >
                            {!modeStored && overrideEnabled === true
                              ? SAME_AS_WORKSPACE_NO_CHOICE
                              : `Same as workspace (${MODE_LABEL[orgMode]})`}
                          </Button>
                          {offeredModes.map((mode) => (
                            <Button
                              key={mode}
                              type="button"
                              variant="outline"
                              size="sm"
                              aria-pressed={overrideMode === mode}
                              disabled={isSaving}
                              onClick={() => {
                                changeTeamSending(dept, 'autoReplyMode', mode);
                              }}
                              className={pillClass(overrideMode === mode)}
                            >
                              {MODE_LABEL[mode]}
                            </Button>
                          ))}
                        </div>
                        <p className="text-[10px] text-muted-foreground">{MODE_HELP}</p>
                        {newContract && (
                          <p className="text-[10px] text-muted-foreground">{CHECK_ONLY_HELP}</p>
                        )}
                        <PartialAnswerChoice
                          groupLabel={`${PARTIAL_ANSWER_TITLE} for ${dept.name}`}
                          value={settings?.autoReplyPartialAnswer}
                          inherited={org.autoReplyPartialAnswer ?? 'hand_to_agent'}
                          onChange={(value) => setDeptPartialAnswer(dept.id, value)}
                          disabled={isSaving}
                          pillClass={pillClass}
                        />
                      </div>
                    )}

                    {/* Threshold override only available when this dept will fire auto-reply */}
                    {(overrideEnabled ?? orgEnabled) && (
                      <div className="pt-3 space-y-2 border-t">
                        {effectiveMode === 'rules_only' && (
                          <p className="text-[10px] text-warning">{RULES_ONLY_NOTE}</p>
                        )}
                        <Disclosure
                          title="Advanced"
                          summary={`AI reply confidence: ${comparedWithWorkspace(overrideThreshold, orgThreshold)}`}
                        >
                          <div className="space-y-2">
                            <div className="flex justify-between items-center">
                              <label
                                htmlFor={`dept-threshold-${dept.id}`}
                                className="text-xs font-medium"
                              >
                                AI reply confidence
                                {overrideThreshold === undefined && (
                                  <span className="ml-1 text-[10px] text-muted-foreground">
                                    (inheriting {formatThreshold(orgThreshold)})
                                  </span>
                                )}
                              </label>
                              <span className="text-xs font-medium text-foreground">
                                {formatThreshold(sliderThreshold)}
                              </span>
                            </div>
                            <input
                              id={`dept-threshold-${dept.id}`}
                              type="range"
                              min={Math.round(DEPT_MIN_THRESHOLD * 100)}
                              max={Math.round(DEPT_MAX_THRESHOLD * 100)}
                              step={1}
                              value={Math.round(sliderThreshold * 100)}
                              disabled={isSaving}
                              onChange={(ev) =>
                                setTempThresholdDept((prev) => ({
                                  ...prev,
                                  [key]: Number(ev.target.value) / 100,
                                }))
                              }
                              // Saved when the change ends, by any input (as the workspace slider).
                              onPointerUp={() => commitDeptThreshold(dept.id, key)}
                              onKeyUp={() => commitDeptThreshold(dept.id, key)}
                              onBlur={() => commitDeptThreshold(dept.id, key)}
                              className="w-full h-2 bg-muted rounded-lg appearance-none cursor-pointer accent-primary"
                            />
                            <p className="text-[10px] text-muted-foreground">
                              AI replies only. Below this, the reply is saved as a suggestion for an
                              agent; above it, it is sent only if it passes the checks every
                              automatic reply passes. Keyword rules and the Telegram bot do not use
                              it. Range 90–100%.
                            </p>
                          </div>
                        </Disclosure>
                      </div>
                    )}

                    {/* Escalation phrases — per dept only */}
                    <div className="pt-3 space-y-2 border-t">
                      <label className="text-xs font-medium">
                        Phrases that stop automatic replies{' '}
                        {phrases.length > 0 && (
                          <span className="text-[10px] text-muted-foreground">
                            ({phrases.length})
                          </span>
                        )}
                      </label>
                      <p className="text-[10px] text-muted-foreground">
                        If a customer&apos;s email contains one of these, no keyword rule and no AI
                        answer is sent; the AI answer is saved as a suggestion for an agent. Does
                        not apply to Telegram or the chat widget.
                      </p>
                      <div className="flex flex-wrap gap-1">
                        {phrases.length === 0 && (
                          <span className="text-xs italic text-muted-foreground">No phrases</span>
                        )}
                        {phrases.map((phrase) => (
                          <span
                            key={phrase}
                            className="flex gap-1 items-center px-2 py-0.5 text-xs text-warning bg-warning-muted rounded-full"
                          >
                            {phrase}
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              disabled={isSaving}
                              onClick={() =>
                                void updateDept(dept.id, (current) => ({
                                  ...current,
                                  escalationPhrases: (current.escalationPhrases ?? []).filter(
                                    (entry) => entry !== phrase
                                  ),
                                }))
                              }
                              aria-label={`Remove phrase ${phrase}`}
                              className="p-0 w-auto h-auto hover:text-destructive data-[inactive]:opacity-50"
                            >
                              <X className="w-3 h-3" />
                            </Button>
                          </span>
                        ))}
                      </div>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={phraseDrafts[key] ?? ''}
                          placeholder='e.g. "speak to a human", "urgent"'
                          disabled={isSaving}
                          onChange={(ev) =>
                            setPhraseDrafts((prev) => ({ ...prev, [key]: ev.target.value }))
                          }
                          onKeyDown={(ev) => {
                            if (ev.key === 'Enter') {
                              ev.preventDefault();
                              const draft = (phraseDrafts[key] ?? '').trim();
                              if (!draft) return;
                              if (phrases.includes(draft)) {
                                setPhraseDrafts((prev) => ({ ...prev, [key]: '' }));
                                return;
                              }
                              if (phrases.length >= MAX_ESCALATION_PHRASES) {
                                setError(
                                  `Maximum ${MAX_ESCALATION_PHRASES} escalation phrases per team.`
                                );
                                return;
                              }
                              void updateDept(dept.id, (current) => ({
                                ...current,
                                escalationPhrases: [...(current.escalationPhrases ?? []), draft],
                              }));
                              setPhraseDrafts((prev) => ({ ...prev, [key]: '' }));
                            }
                          }}
                          className="flex-1 px-2 py-1 text-xs rounded border bg-input text-foreground border-border placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-50"
                        />
                        <Button
                          type="button"
                          size="sm"
                          disabled={isSaving || !(phraseDrafts[key] ?? '').trim()}
                          onClick={() => {
                            const draft = (phraseDrafts[key] ?? '').trim();
                            if (!draft) return;
                            if (phrases.includes(draft)) {
                              setPhraseDrafts((prev) => ({ ...prev, [key]: '' }));
                              return;
                            }
                            if (phrases.length >= MAX_ESCALATION_PHRASES) {
                              setError(
                                `Maximum ${MAX_ESCALATION_PHRASES} escalation phrases per team.`
                              );
                              return;
                            }
                            void updateDept(dept.id, (current) => ({
                              ...current,
                              escalationPhrases: [...(current.escalationPhrases ?? []), draft],
                            }));
                            setPhraseDrafts((prev) => ({ ...prev, [key]: '' }));
                          }}
                          className="gap-1 items-center px-2 py-1 h-auto text-xs"
                        >
                          <Plus className="w-3 h-3" />
                          Add
                        </Button>
                      </div>
                    </div>

                    {/* The team's own topics: added to the built-in and the workspace's ones */}
                    {topicsSupported && (
                      <div className="pt-3 space-y-2 border-t">
                        <p className="text-xs font-medium">
                          Extra restricted topics for this team{' '}
                          {teamTopics.length > 0 && (
                            <span className="text-[10px] text-muted-foreground">
                              ({teamTopics.length})
                            </span>
                          )}
                        </p>
                        <p className="text-[10px] text-muted-foreground">
                          {teamAlsoApplies(orgTopics.length)}
                        </p>
                        {canChangeTopics ? (
                          <RestrictedTopicsField
                            label={`${dept.name} restricted topics`}
                            topics={teamTopics}
                            alsoApplies={orgTopics}
                            emptyText="No extra topics"
                            placeholder='e.g. "contract changes"'
                            disabled={isSaving}
                            onAdd={(topic) => changeTopics(dept.id, { add: topic })}
                            onRemove={(topic) => changeTopics(dept.id, { remove: topic })}
                          />
                        ) : (
                          <TopicsReadOnly
                            label={`${dept.name} restricted topics`}
                            topics={teamTopics}
                            emptyText="No extra topics"
                          />
                        )}
                      </div>
                    )}

                    {hasOverride && (
                      <div className="pt-3 border-t">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={isSaving}
                          onClick={() => resetDept(dept)}
                          className="p-0 h-auto text-xs text-muted-foreground hover:text-foreground hover:underline hover:bg-transparent"
                        >
                          Reset all overrides for {dept.name}
                        </Button>
                        {teamTopics.length > 0 && (
                          <p className="text-[10px] text-muted-foreground">{RESET_KEEPS_TOPICS}</p>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>
      {rulesSection}
    </div>
  );
};
