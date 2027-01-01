import { Button } from '@/components/ui/Button';
import { Disclosure } from '@/components/ui/Disclosure';
import { Toggle } from '@/components/ui/Toggle';
import { type AutoReplyMode } from '@/services/organization.service';
import { RULE_MEANING_NOTE } from './AutoReplyStartConfirm';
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

// The card's markup. Its state and saves are in useAutoReplySettings.ts, a team's row in
// AutoReplyTeamRow.tsx, the settings' shape and texts in autoReplySettingsModel.ts.
// Unified AI Auto-Reply. Default row at top applies to every dept; per-dept
// rows override individual fields. Same PATCH /api/organizations/auto-reply
// endpoint as before — no BE change.

import {
  formatThreshold,
  thresholdSummary,
  MODE_LABEL,
  MODE_HELP,
  CHECK_ONLY_HELP,
  INHERITED_AI_OPTIONS_NOTE,
  RULES_ONLY_NOTE,
} from './autoReplySettingsModel';

// Kept importable from here: suites import these from the component file.
export { SAME_AS_WORKSPACE_NO_CHOICE, CHECK_ONLY_HELP } from './autoReplySettingsModel';

import type { AutoReplyCard } from './AutoReplyTeamRow';

/**
 * Settings → Auto-Reply: the workspace ("Default") row — the switch, what is answered, the
 * threshold, the AI options, restricted topics and held replies. Moved out of
 * AutoReplyConfiguration.tsx unchanged (2026-12-30).
 */
export const AutoReplyWorkspaceRow = ({
  card,
  orgEnabled,
  orgThreshold,
  orgMode,
  offeredModes,
}: {
  card: AutoReplyCard;
  orgEnabled: boolean;
  orgThreshold: number;
  orgMode: AutoReplyMode;
  offeredModes: AutoReplyMode[];
}) => {
  const {
    canChangeTopics,
    org,
    perDept,
    modeStored,
    newContract,
    setPendingStart,
    saving,
    topicsSupported,
    doseRuleSupported,
    holdPhrasesSupported,
    setTempThresholdOrg,
    saveOrg,
    changeTopics,
    commitOrgThreshold,
    anyAutoReplyOn,
    orgTopics,
    teamRows,
    otherTopicTeams,
  } = card;
  const orgRequestMissing = org.autoReplyRequestMissingInfo ?? true;
  const orgSuggest = org.autoReplySuggestSolutions ?? true;
  return (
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
              Off: no keyword rule and no AI reply is emailed. Each team can override below. A
              mailbox can also be switched off on its card in Integrations.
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
              {newContract && <p className="text-xs text-muted-foreground">{RULE_MEANING_NOTE}</p>}
              {newContract && <p className="text-xs text-muted-foreground">{CHECK_ONLY_HELP}</p>}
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
                  The AI emails the customer to ask for details when a message is incomplete.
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
                      AI replies only. Below this, the reply is saved as a suggestion for an agent;
                      above it, it is sent only if it passes the checks every automatic reply
                      passes. Keyword rules and the Telegram bot do not use it.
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
  );
};
