import { Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Disclosure } from '@/components/ui/Disclosure';
import { type AutoReplyMode } from '@/services/organization.service';
import { RestrictedTopicsField, TopicsReadOnly } from './RestrictedTopicsField';
import { PARTIAL_ANSWER_TITLE, PartialAnswerChoice } from './PartialAnswerChoice';

import {
  DEPT_MIN_THRESHOLD,
  DEPT_MAX_THRESHOLD,
  MAX_ESCALATION_PHRASES,
  formatThreshold,
  comparedWithWorkspace,
  MODE_LABEL,
  SAME_AS_WORKSPACE_NO_CHOICE,
  MODE_HELP,
  CHECK_ONLY_HELP,
  RULES_ONLY_NOTE,
  overridesDefault,
  RESET_KEEPS_TOPICS,
  extraTopics,
  teamAlsoApplies,
  pillClass,
} from './autoReplySettingsModel';
import type { useAutoReplySettings } from './useAutoReplySettings';

/** Everything the card holds and does, as the hook returns it. */
export type AutoReplyCard = ReturnType<typeof useAutoReplySettings>;

/**
 * Settings → Auto-Reply: one team's row — what it inherits, what it overrides, and its own stop
 * phrases and extra restricted topics. Moved out of AutoReplyConfiguration.tsx unchanged
 * (2026-12-30), the third step of splitting it.
 */
export const AutoReplyTeamRow = ({
  dept,
  card,
  orgEnabled,
  orgThreshold,
  orgMode,
  offeredModes,
}: {
  dept: AutoReplyCard['teamRows'][number];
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
    saving,
    setError,
    phraseDrafts,
    setPhraseDrafts,
    topicsSupported,
    tempThresholdDept,
    setTempThresholdDept,
    updateDept,
    changeTopics,
    commitDeptThreshold,
    changeTeamSending,
    setDeptPartialAnswer,
    resetDept,
    orgTopics,
  } = card;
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
    if (overrideEnabled === false) return { label: 'Override: off', tone: 'red' as const };
    if (overrideEnabled === true) return { label: 'Override: on', tone: 'green' as const };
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
          {isSaving && <span className="text-[10px] text-muted-foreground">Saving…</span>}
          <span className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${summaryClass}`}>
            {summary.label}
          </span>
        </div>
      </div>
      <div className="px-3 pt-1 pb-3 space-y-3 bg-muted/10">
        {/* Override toggle: tri-state via two explicit choices */}
        <div className="flex flex-wrap gap-2 items-center pt-2">
          <span className="text-xs text-muted-foreground">Automatic replies for this team:</span>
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
              <span className="text-xs text-muted-foreground">What replies on its own:</span>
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
            {newContract && <p className="text-[10px] text-muted-foreground">{CHECK_ONLY_HELP}</p>}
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
                  <label htmlFor={`dept-threshold-${dept.id}`} className="text-xs font-medium">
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
                  AI replies only. Below this, the reply is saved as a suggestion for an agent;
                  above it, it is sent only if it passes the checks every automatic reply passes.
                  Keyword rules and the Telegram bot do not use it. Range 90–100%.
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
              <span className="text-[10px] text-muted-foreground">({phrases.length})</span>
            )}
          </label>
          <p className="text-[10px] text-muted-foreground">
            If a customer&apos;s email contains one of these, no keyword rule and no AI answer is
            sent; the AI answer is saved as a suggestion for an agent. Does not apply to Telegram or
            the chat widget.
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
              onChange={(ev) => setPhraseDrafts((prev) => ({ ...prev, [key]: ev.target.value }))}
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
                    setError(`Maximum ${MAX_ESCALATION_PHRASES} escalation phrases per team.`);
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
                  setError(`Maximum ${MAX_ESCALATION_PHRASES} escalation phrases per team.`);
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
                <span className="text-[10px] text-muted-foreground">({teamTopics.length})</span>
              )}
            </p>
            <p className="text-[10px] text-muted-foreground">{teamAlsoApplies(orgTopics.length)}</p>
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
};
