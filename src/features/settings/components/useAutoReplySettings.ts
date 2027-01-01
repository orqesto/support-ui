import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AlertState } from '@/features/settings/components/integrations/types';
import { useAiDraftsOff } from '@/features/settings/hooks/useAiDraftsOff';
import { useDepartments } from '@/hooks/useDepartments';
import { deriveTeamsEnabled } from '@/hooks/useTeamsEnabled';
import { usePermissions } from '@/hooks/usePermissions';
import { logger } from '@/lib/logger';
import {
  organizationService,
  type AutoReplyMode,
  type AutoReplyPartialAnswer,
  type AutoReplySave,
} from '@/services/organization.service';
import { getApiErrorMessage, getErrorBody, getErrorStatus } from '@/lib/errorMessages';
import { Permission } from '@/types/roles';
import { type AutoReplyStart } from './AutoReplyStartConfirm';
import {
  DOSE_RULE_TITLE,
  HOLD_PHRASES_LABEL,
  RESTRICTED_TOPICS_TITLE,
} from './RestrictedTopicsField';
import { readHoldPhrases, readRestrictedTopics, restrictedTopicsRefusal } from './restrictedTopics';
import { TOPICS_ADMIN_ONLY, readTopicTeams } from './OtherTeamTopics';
import type { RestrictedTopicTeam } from '@/types/api';
import { PARTIAL_ANSWER_LABEL, PARTIAL_ANSWER_TITLE } from './PartialAnswerChoice';

import {
  hasOtherOverrides,
  MODE_LABEL,
  STALE_SETTINGS,
  teamChange,
  isMode,
  widenedByReset,
  overridesDefault,
  TOPIC_ALREADY_LISTED,
  notFoundSentence,
  withoutTopics,
  type Settings,
} from './autoReplySettingsModel';

/**
 * Settings → Auto-Reply: what the card holds and does — the stored settings (workspace and per
 * team), reading them, the queue every save goes through, and each change the card offers. Moved
 * out of AutoReplyConfiguration.tsx unchanged (2026-12-30), the second step of splitting it: the
 * component file keeps what is drawn.
 */
export const useAutoReplySettings = (onShowAlert: (alert: AlertState) => void) => {
  const { hasPermission, isOrgAdmin } = usePermissions();
  // Workspace admins and moderators (MANAGE_AUTO_REPLY); others see a read-only summary.
  const canManage = hasPermission(Permission.MANAGE_AUTO_REPLY);
  // Restricted topics are a safety list: the backend lets only a workspace admin change them
  // (403 ROLE_REQUIRED for a moderator), so anyone else reads them.
  const canChangeTopics = canManage && isOrgAdmin;
  const { off: aiDraftsOff } = useAiDraftsOff();
  const { data: departments = [], teamsEnabled: teamsMode } = useDepartments();
  // Teams off: no per-team rows, except one that still carries an override (so it can be reset).
  const teamsEnabled = deriveTeamsEnabled(teamsMode, departments);
  const activeDepts = useMemo(() => departments.filter((dept) => dept.active), [departments]);

  // Org-level (the "Default" row). Source-of-truth lives on the server; this is
  // the local mirror. Ref guards against concurrent toggle races at the org
  // level just like perDeptRef does at the dept level (rapid double-click).
  const [org, setOrg] = useState<Settings>({});
  const orgRef = useRef<Settings>({});
  // Per-dept overrides keyed by stringified dept id. Same race-safe ref pattern
  // as the original DepartmentAutoReplySettings — overlapping saves on
  // different rows must each read the latest merged map, not a stale closure.
  const [perDept, setPerDept] = useState<Record<string, Settings>>({});
  const perDeptRef = useRef<Record<string, Settings>>({});

  // Has the workspace ever stored WHAT replies on its own? The read answers `all` for an unset
  // choice (as the backend acts), so the stored key itself is read from the workspace row.
  // Not known until the settings are read: nothing can be switched on before that.
  const [modeStored, setModeStored] = useState(false);
  /**
   * The settings' `updatedAt` as last read or saved, sent back with every save: the server
   * refuses a save from a page that is behind (409). `undefined` = this backend has neither the
   * guard, nor the per-team change, nor "checked, not sent" — the card then works as before.
   */
  const updatedAtRef = useRef<string | null | undefined>(undefined);
  // A save answered 409 (the page is behind): the settings are being read again. Every save
  // still queued behind it was made on the same stale page, so it is dropped, not sent — one
  // "Not saved", one re-read. Each save remembers the epoch it was made in (a 409 starts a new
  // one), so a queued save is dropped also when the re-read lands before its turn: it must not go
  // out with the fresh stamp either. A save made while the re-read is out is dropped too
  // (`reloadPendingRef`, cleared when the read lands).
  const staleEpochRef = useRef(0);
  const reloadPendingRef = useRef(false);
  const [newContract, setNewContract] = useState(false);
  /** The settings could not be read: nothing here is offered until a read succeeds. */
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  /** What is about to be switched on, awaiting the confirmation that names the mailboxes. */
  const [pendingStart, setPendingStart] = useState<{
    start: AutoReplyStart;
    apply: () => void;
  } | null>(null);

  const [loading, setLoading] = useState(true);
  /** Which rows have a save queued or in flight: 'org', or a team's id as text. */
  const [saving, setSaving] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const [phraseDrafts, setPhraseDrafts] = useState<Record<string, string>>({});
  // False until the backend returns the list: an older one does not know the setting, and a save
  // to it would be dropped without a word — so the section is not offered at all.
  const [topicsSupported, setTopicsSupported] = useState(false);
  // False until the backend returns the switch: an older one does not know it.
  const [doseRuleSupported, setDoseRuleSupported] = useState(false);
  // False until the backend returns the held phrases: an older one does not know the list.
  const [holdPhrasesSupported, setHoldPhrasesSupported] = useState(false);
  /** Every team that has stored topics — also a switched-off or deleted one — as the server lists them. */
  const [topicTeams, setTopicTeams] = useState<RestrictedTopicTeam[]>([]);

  // Threshold is editable via a slider that saves when the change ends (commitOrgThreshold);
  // mid-drag we hold the value locally so the slider stays responsive.
  const [tempThresholdOrg, setTempThresholdOrg] = useState<number | null>(null);
  const [tempThresholdDept, setTempThresholdDept] = useState<Record<string, number>>({});

  /** Reads the settings as stored and shows them; `stale()` true = the answer is no longer wanted. */
  const loadStored = useCallback(async (stale: () => boolean = () => false) => {
    const [auto, orgRow] = await Promise.all([
      organizationService.getAutoReply(),
      organizationService.getCurrent(),
    ]);
    if (stale()) return;
    const initialOrg: Settings = {
      autoReplyEnabled: auto.enabled,
      autoReplyMode: auto.mode,
      autoReplyRequestMissingInfo: auto.requestMissingInfo,
      autoReplySuggestSolutions: auto.suggestSolutions,
      autoReplyHighConfidenceThreshold: auto.highConfidenceThreshold,
      autoReplyPartialAnswer: auto.partialAnswer,
      autoReplyDoseRule: auto.doseRule === true,
      autoReplyHoldPhrases: readHoldPhrases(auto.holdPhrases) ?? [],
      restrictedTopics: readRestrictedTopics(auto.restrictedTopics) ?? [],
    };
    setTopicsSupported(readRestrictedTopics(auto.restrictedTopics) !== null);
    setDoseRuleSupported(typeof auto.doseRule === 'boolean');
    setHoldPhrasesSupported(readHoldPhrases(auto.holdPhrases) !== null);
    setTopicTeams(readTopicTeams(auto.restrictedTopicTeams) ?? []);
    setOrg(initialOrg);
    orgRef.current = initialOrg;
    const settings: Record<string, unknown> = orgRow.settings ?? {};
    updatedAtRef.current = auto.updatedAt;
    setNewContract(auto.updatedAt !== undefined);
    // The backend says what is stored; one that does not is read from the workspace row.
    setModeStored(
      auto.modeStored !== undefined
        ? auto.modeStored !== null
        : settings.autoReplyMode === 'all' || settings.autoReplyMode === 'rules_only'
    );
    const dept = (
      auto.departmentSettings && typeof auto.departmentSettings === 'object'
        ? auto.departmentSettings
        : (settings.departmentSettings ?? {})
    ) as Record<string, Settings>;
    setPerDept(dept);
    perDeptRef.current = dept;
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    // A confirmation still open describes the settings as they were: it does not outlive a re-read.
    setPendingStart(null);
    void (async () => {
      try {
        await loadStored(() => cancelled);
        if (!cancelled) {
          setLoadFailed(false);
          // The page is current again: saves made from now on are sent.
          reloadPendingRef.current = false;
        }
      } catch (err) {
        if (cancelled) return;
        logger.error('Failed to load auto-reply settings:', err);
        setError(getApiErrorMessage(err) ?? 'Failed to load the automatic reply settings.');
        setLoadFailed(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadStored, loadAttempt]);

  // Every save of this card runs after the one before it, so each builds on what the last one
  // left (two saves in flight used to send two stale copies of the team map), and each takes
  // the stored state from its response — the screen shows what is saved, also by someone else.
  const queueRef = useRef<Promise<unknown>>(Promise.resolve());
  const savingCountRef = useRef<Record<string, number>>({});
  const queued = useCallback((scope: string, job: () => Promise<boolean>): Promise<boolean> => {
    savingCountRef.current[scope] = (savingCountRef.current[scope] ?? 0) + 1;
    setSaving((prev) => ({ ...prev, [scope]: true }));
    const epoch = staleEpochRef.current;
    const guarded = (): Promise<boolean> =>
      epoch !== staleEpochRef.current || reloadPendingRef.current ? Promise.resolve(false) : job();
    const run = queueRef.current.then(guarded, guarded).finally(() => {
      savingCountRef.current[scope] -= 1;
      if (savingCountRef.current[scope] === 0) setSaving((prev) => ({ ...prev, [scope]: false }));
    });
    queueRef.current = run;
    return run;
  }, []);

  /** What the server answered a save with: the lists and the team map as they are stored now. */
  const applyStored = useCallback((stored: unknown): boolean => {
    const data = (stored as { data?: Record<string, unknown> } | undefined)?.data;
    if (!data || typeof data !== 'object') return false;
    if (typeof data.updatedAt === 'string') updatedAtRef.current = data.updatedAt;
    // EVERYTHING the answer carries is what is stored now — also when this save was about
    // something else (a topic): the switch and the choice may have been changed by someone else,
    // and the next confirmation must describe what is stored, not what this page read earlier.
    const before = JSON.stringify([orgRef.current.autoReplyEnabled, orgRef.current.autoReplyMode]);
    const fresh: Settings = {
      ...(typeof data.enabled === 'boolean' && { autoReplyEnabled: data.enabled }),
      ...(isMode(data.mode) && { autoReplyMode: data.mode }),
      ...(typeof data.requestMissingInfo === 'boolean' && {
        autoReplyRequestMissingInfo: data.requestMissingInfo,
      }),
      ...(typeof data.suggestSolutions === 'boolean' && {
        autoReplySuggestSolutions: data.suggestSolutions,
      }),
      ...(typeof data.highConfidenceThreshold === 'number' && {
        autoReplyHighConfidenceThreshold: data.highConfidenceThreshold,
      }),
      ...((data.partialAnswer === 'hand_to_agent' ||
        data.partialAnswer === 'send_and_follow_up') && {
        autoReplyPartialAnswer: data.partialAnswer,
      }),
      ...(readHoldPhrases(data.holdPhrases) !== null && {
        autoReplyHoldPhrases: readHoldPhrases(data.holdPhrases) ?? [],
      }),
    };
    if (Object.keys(fresh).length > 0) {
      orgRef.current = { ...orgRef.current, ...fresh };
      setOrg((prev) => ({ ...prev, ...fresh }));
    }
    if ('modeStored' in data) setModeStored(data.modeStored !== null && isMode(data.modeStored));
    const teamsBefore = JSON.stringify(perDeptRef.current);
    const topics = readRestrictedTopics(data.restrictedTopics);
    if (topics) {
      orgRef.current = { ...orgRef.current, restrictedTopics: topics };
      setOrg((prev) => ({ ...prev, restrictedTopics: topics }));
    }
    const topicTeamsNow = readTopicTeams(data.restrictedTopicTeams);
    if (topicTeamsNow) setTopicTeams(topicTeamsNow);
    const teams = data.departmentSettings;
    const hasTeams = Boolean(teams) && typeof teams === 'object';
    if (hasTeams) {
      perDeptRef.current = teams as Record<string, Settings>;
      setPerDept(perDeptRef.current);
    }
    // A confirmation still open described the switch, the choice and the teams as they were.
    if (
      before !== JSON.stringify([orgRef.current.autoReplyEnabled, orgRef.current.autoReplyMode]) ||
      teamsBefore !== JSON.stringify(perDeptRef.current)
    )
      setPendingStart(null);
    return hasTeams;
  }, []);

  const saveFailed = useCallback(
    (err: unknown, fallback: string, description: string, plain?: string) => {
      // Someone else saved since this page read the settings (409 to `expectedUpdatedAt`):
      // nothing was written. The server's sentence is shown and the settings are read again —
      // the change is NOT sent a second time; the person makes it on what is stored now.
      if (getErrorStatus(err) === 409 && updatedAtRef.current !== undefined) {
        const sentence = getApiErrorMessage(err) ?? STALE_SETTINGS;
        staleEpochRef.current += 1;
        reloadPendingRef.current = true;
        setPendingStart(null);
        onShowAlert({ open: true, title: 'Not saved', description: sentence, variant: 'error' });
        setLoadAttempt((count) => count + 1);
        setError(sentence);
        return;
      }
      setError(plain ?? restrictedTopicsRefusal(err) ?? getApiErrorMessage(err) ?? fallback);
      onShowAlert({
        open: true,
        title: 'Save failed',
        description: plain ?? description,
        variant: 'error',
      });
    },
    [onShowAlert]
  );

  const saveOrg = useCallback(
    (
      patch: Partial<{
        enabled: boolean;
        mode: AutoReplyMode;
        requestMissingInfo: boolean;
        suggestSolutions: boolean;
        highConfidenceThreshold: number;
        partialAnswer: AutoReplyPartialAnswer;
        doseRule: boolean;
        holdPhrases: string[];
      }>
    ): Promise<boolean> =>
      queued('org', async () => {
        setError(null);
        const previous = orgRef.current;
        const optimistic: Settings = {
          ...previous,
          ...(patch.enabled !== undefined && { autoReplyEnabled: patch.enabled }),
          ...(patch.mode !== undefined && { autoReplyMode: patch.mode }),
          ...(patch.requestMissingInfo !== undefined && {
            autoReplyRequestMissingInfo: patch.requestMissingInfo,
          }),
          ...(patch.suggestSolutions !== undefined && {
            autoReplySuggestSolutions: patch.suggestSolutions,
          }),
          ...(patch.highConfidenceThreshold !== undefined && {
            autoReplyHighConfidenceThreshold: patch.highConfidenceThreshold,
          }),
          ...(patch.partialAnswer !== undefined && { autoReplyPartialAnswer: patch.partialAnswer }),
          ...(patch.doseRule !== undefined && { autoReplyDoseRule: patch.doseRule }),
          ...(patch.holdPhrases !== undefined && { autoReplyHoldPhrases: patch.holdPhrases }),
        };
        orgRef.current = optimistic;
        try {
          const stored = await organizationService.updateAutoReply({
            ...patch,
            ...(typeof updatedAtRef.current === 'string' && {
              expectedUpdatedAt: updatedAtRef.current,
            }),
          });
          setOrg(optimistic);
          if (patch.mode !== undefined) setModeStored(true);
          applyStored(stored);
          const field =
            patch.enabled !== undefined
              ? `Automatic email replies ${patch.enabled ? 'on' : 'off'}`
              : patch.mode !== undefined
                ? `Automatic email replies: ${MODE_LABEL[patch.mode]}`
                : patch.requestMissingInfo !== undefined
                  ? `Missing-info requests ${patch.requestMissingInfo ? 'on' : 'off'}`
                  : patch.suggestSolutions !== undefined
                    ? `Suggest-solutions ${patch.suggestSolutions ? 'on' : 'off'}`
                    : patch.highConfidenceThreshold !== undefined
                      ? `AI reply confidence set to ${Math.round(patch.highConfidenceThreshold * 100)}%`
                      : patch.partialAnswer !== undefined
                        ? `${PARTIAL_ANSWER_TITLE}: ${PARTIAL_ANSWER_LABEL[patch.partialAnswer]}`
                        : patch.doseRule !== undefined
                          ? `${DOSE_RULE_TITLE}: ${patch.doseRule ? 'on' : 'off'}`
                          : patch.holdPhrases !== undefined
                            ? `${HOLD_PHRASES_LABEL} updated`
                            : 'Default updated';
          onShowAlert({ open: true, title: 'Saved', description: field, variant: 'success' });
          return true;
        } catch (err) {
          orgRef.current = previous;
          logger.error('Failed to save org auto-reply:', err);
          saveFailed(
            err,
            'Failed to save the default. Please try again.',
            'Could not save the workspace default.'
          );
          return false;
        }
      }),
    [applyStored, onShowAlert, queued, saveFailed]
  );

  /**
   * One team's settings, changed from what is known NOW (not from what was on screen at the
   * click). `change` returns the team's new settings, or null to drop every override. The PATCH
   * replaces the whole team map, so every team is sent; restricted topics are never part of it —
   * the server keeps each team's topics, and they change only through changeTopics below.
   */
  const updateDept = useCallback(
    (deptId: number, change: (current: Settings) => Settings | null): Promise<boolean> =>
      queued(String(deptId), async () => {
        const key = String(deptId);
        setError(null);
        let previous = perDeptRef.current;
        const perTeam = updatedAtRef.current !== undefined;
        if (!perTeam) {
          // An older backend takes only the whole team map, which REPLACES what is stored: it is
          // built on what is stored now, not on this page's copy (a page opened a while ago would
          // write back a team another admin has since switched off). A read that fails saves
          // nothing. The per-team change below needs neither.
          try {
            const fresh = (await organizationService.getAutoReply()).departmentSettings;
            if (fresh && typeof fresh === 'object') previous = fresh as Record<string, Settings>;
          } catch (err) {
            logger.error(`Failed to read the settings before saving dept ${deptId}:`, err);
            saveFailed(
              err,
              'The current settings could not be read, so nothing was saved. Please try again.',
              'Could not save the override for this team.'
            );
            return false;
          }
        }
        const { restrictedTopics: topics, ...current } = previous[key] ?? {};
        const changed = change(current);
        const kept = changed && hasOtherOverrides(changed) ? changed : null;
        const local = { ...previous };
        const own = { ...kept, ...(topics?.length ? { restrictedTopics: topics } : {}) };
        if (Object.keys(own).length > 0) local[key] = own;
        else delete local[key];
        const delta = teamChange(current, kept ?? {});
        // Nothing changes (a slider put back where it was, a second press of the same choice):
        // nothing is sent — an empty change is refused by the server.
        if (perTeam && Object.keys(delta).length === 0) return true;
        perDeptRef.current = local;
        try {
          const stored = await organizationService.updateAutoReply(
            perTeam
              ? {
                  // ONLY this team, and only the keys that change: the server applies them onto
                  // the team's stored settings and leaves every other team as it is.
                  teamSettingsChange: {
                    departmentId: deptId,
                    settings: delta,
                  },
                  ...(typeof updatedAtRef.current === 'string' && {
                    expectedUpdatedAt: updatedAtRef.current,
                  }),
                }
              : ({ departmentSettings: withoutTopics(local) } as AutoReplySave)
          );
          if (!applyStored(stored)) setPerDept(local);
          return true;
        } catch (err) {
          perDeptRef.current = previous;
          setPerDept(previous);
          logger.error(`Failed to save dept ${deptId} auto-reply:`, err);
          saveFailed(
            err,
            'Failed to save the override. Please try again.',
            'Could not save the override for this team.'
          );
          return false;
        }
      }),
    [applyStored, queued, saveFailed]
  );

  /**
   * Reads the settings again after a topic change answered 404 (someone else removed the topic or
   * the team meanwhile). The WHOLE card is replaced by the read, not only the topic lists: the
   * read's `updatedAt` becomes the stamp the next save sends, and a stamp vouches for everything
   * on screen — kept beside an older switch or team map, it would let a save made from them pass
   * the server's stale-page guard (and without it, the next save answered 409).
   */
  const refreshTopics = useCallback(async () => {
    await loadStored();
    // A confirmation still open described the settings as they were.
    setPendingStart(null);
  }, [loadStored]);

  /** A list's own topics as the page holds them now (the workspace's, or one team's). */
  const topicsIn = useCallback(
    (deptId: number | null): readonly string[] =>
      (deptId === null
        ? orgRef.current.restrictedTopics
        : perDeptRef.current[String(deptId)]?.restrictedTopics) ?? [],
    []
  );
  /**
   * Add or remove ONE restricted topic. Only the change is sent, and the server applies it to
   * the list as it is stored — so a page opened a while ago, or a second admin, cannot erase
   * topics by saving an old copy of the list. The lists shown are then the ones in the answer.
   */
  const changeTopics = useCallback(
    (deptId: number | null, change: { add: string } | { remove: string }): Promise<boolean> =>
      queued(deptId === null ? 'org' : String(deptId), async () => {
        setError(null);
        try {
          const before = topicsIn(deptId);
          const stored = await organizationService.updateAutoReply({
            restrictedTopicsChange: {
              ...(deptId === null
                ? { scope: 'workspace' as const }
                : { scope: 'team' as const, departmentId: deptId }),
              ...('add' in change ? { add: [change.add] } : { remove: [change.remove] }),
            },
            // The stale-page stamp, as on every other save of this card.
            ...(typeof updatedAtRef.current === 'string' && {
              expectedUpdatedAt: updatedAtRef.current,
            }),
          });
          applyStored(stored);
          // The server keeps a topic it already stores under another spelling: answered 200, and
          // the list is as it was — "Saved" would be untrue.
          const after = topicsIn(deptId);
          if ('add' in change && before.join('\n') === after.join('\n')) {
            onShowAlert({
              open: true,
              title: TOPIC_ALREADY_LISTED,
              description: `“${change.add}” is already a restricted topic here.`,
              variant: 'info',
            });
          } else if (deptId === null) {
            onShowAlert({
              open: true,
              title: 'Saved',
              description: `${RESTRICTED_TOPICS_TITLE} updated`,
              variant: 'success',
            });
          }
          return true;
        } catch (err) {
          logger.error('Failed to save restricted topics:', err);
          saveFailed(
            err,
            'Failed to save the restricted topics. Please try again.',
            'Could not save the restricted topics.',
            // The team was switched off or deleted meanwhile (404), or the role is not enough
            // (403 ROLE_REQUIRED): said plainly. Any other 404 keeps the server's own sentence.
            getErrorStatus(err) === 404
              ? notFoundSentence(err, deptId !== null)
              : getErrorStatus(err) === 403 && getErrorBody(err)?.code === 'ROLE_REQUIRED'
                ? TOPICS_ADMIN_ONLY
                : undefined
          );
          // Not there any more (404): someone else removed the topic or the team meanwhile, so
          // the lists on screen are stale — read them again instead of leaving a chip that
          // answers 404 on every click.
          if (getErrorStatus(err) === 404) {
            await refreshTopics().catch((reloadErr: unknown) =>
              logger.error('Failed to re-read auto-reply settings:', reloadErr)
            );
          }
          return false;
        }
      }),
    [applyStored, refreshTopics, onShowAlert, queued, saveFailed, topicsIn]
  );

  const setDeptKey = <Key extends keyof Settings>(deptId: number, key: Key, value: Settings[Key]) =>
    void updateDept(deptId, (current) => {
      const { [key]: _omit, ...rest } = current;
      return value === undefined ? rest : { ...rest, [key]: value };
    });

  /**
   * The confidence sliders save the value held while it changed, once, when the change ENDS
   * (pointer up, key up, blur); nothing is saved while dragging. No held value = nothing changed.
   */
  const commitOrgThreshold = () => {
    if (tempThresholdOrg === null) return;
    void saveOrg({ highConfidenceThreshold: tempThresholdOrg });
    setTempThresholdOrg(null);
  };
  const commitDeptThreshold = (deptId: number, key: string) => {
    const value = tempThresholdDept[key];
    if (value === undefined) return;
    setDeptKey(deptId, 'autoReplyHighConfidenceThreshold', value);
    setTempThresholdDept((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  /**
   * A team change that can make the team START sending — its enable, its mode, or a reset of all
   * its overrides. One that does (replies at all, or the AI's) is confirmed first, naming that
   * team's mailboxes; anything else is saved at once. A team switched on while the workspace
   * never stored what replies gets keyword rules only, as the workspace's first enable does.
   * `change` returns the team's new settings, or null to drop every override.
   */
  const changeTeam = (
    dept: { id: number; name: string },
    change: (current: Settings) => Settings | null
  ) => {
    // While the workspace's own save is out, what the team would inherit is not settled.
    if ((savingCountRef.current.org ?? 0) > 0) return;
    const now = perDeptRef.current[String(dept.id)] ?? {};
    const next = change(now) ?? {};
    // The workspace as SAVED (not a save still on its way).
    const orgOn = org.autoReplyEnabled ?? false;
    const orgHas: AutoReplyMode = org.autoReplyMode ?? 'all';
    const wasOn = now.autoReplyEnabled ?? orgOn;
    const willOn = next.autoReplyEnabled ?? orgOn;
    const first = !wasOn && willOn && !modeStored && next.autoReplyMode === undefined;
    // "Same as workspace" for a team switched on by its own override, under a workspace that never
    // stored what replies: the server stores keyword rules only (BE autoReplySettingsWrite, F10),
    // so the AI does not start replying and nothing about it is asked.
    const inheritsNoChoice =
      !modeStored && next.autoReplyEnabled === true && next.autoReplyMode === undefined;
    const willMode: AutoReplyMode =
      first || inheritsNoChoice ? 'rules_only' : (next.autoReplyMode ?? orgHas);
    const apply = () =>
      void updateDept(dept.id, (current) => {
        const changed = change(current);
        return first ? { ...changed, autoReplyMode: 'rules_only' as const } : changed;
      });
    const team = { id: dept.id, name: dept.name };
    const wasMode: AutoReplyMode = now.autoReplyMode ?? orgHas;
    // A reset also drops the team's own limits: what gets wider than what the team inherits is
    // said, and asked, before it happens.
    const changes = change(now) === null && willOn ? widenedByReset(now, org) : [];
    if (!wasOn && willOn)
      setPendingStart({
        start: { kind: first ? 'first' : 'again', mode: willMode, team, changes },
        apply,
      });
    else if (willOn && wasMode !== 'all' && willMode === 'all')
      setPendingStart({ start: { kind: 'ai', mode: 'all', from: wasMode, team, changes }, apply });
    // Out of "check only" into "keyword rules only": the keyword rules, checked and not sent
    // until now, start being sent.
    else if (willOn && wasMode === 'check_only' && willMode === 'rules_only')
      setPendingStart({ start: { kind: 'kb', mode: 'rules_only', team, changes }, apply });
    else if (changes.length > 0)
      setPendingStart({ start: { kind: 'wider', mode: willMode, team, changes }, apply });
    else apply();
  };
  const changeTeamSending = (
    dept: { id: number; name: string },
    key: 'autoReplyEnabled' | 'autoReplyMode',
    value: boolean | AutoReplyMode | undefined
  ) => {
    if (perDeptRef.current[String(dept.id)]?.[key] === value) return;
    changeTeam(dept, (current) => {
      const { [key]: _omit, ...rest } = current;
      return value === undefined ? rest : { ...rest, [key]: value };
    });
  };

  /** A team's partial-answer choice; `undefined` = same as the workspace (the key is dropped). */
  const setDeptPartialAnswer = (deptId: number, value: AutoReplyPartialAnswer | undefined) => {
    const current = perDeptRef.current[String(deptId)]?.autoReplyPartialAnswer;
    if (value === undefined && current === undefined) return;
    setDeptKey(deptId, 'autoReplyPartialAnswer', value);
  };

  /** Drops every override of the team. Its extra restricted topics are the server's to keep. */
  const resetDept = (dept: { id: number; name: string }) => changeTeam(dept, () => null);

  // Rules send only where Auto-Reply is on: the Default row, or a team that overrides it on.
  const anyAutoReplyOn =
    org.autoReplyEnabled === true ||
    Object.values(perDept).some((settings) => settings?.autoReplyEnabled === true);
  const orgTopics = org.restrictedTopics ?? [];
  // Team rows on the page: every active team, or — teams off — only one that overrides something.
  const teamRows = teamsEnabled
    ? activeDepts
    : activeDepts.filter((dept) => overridesDefault(perDept[String(dept.id)]));
  /** Teams with stored topics that have no place of their own on the page (`shown` = those that do). */
  const otherTopicTeams = (shown: readonly { id: number }[]): RestrictedTopicTeam[] =>
    topicTeams.filter((team) => !shown.some((dept) => dept.id === team.departmentId));
  return {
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
  };
};
