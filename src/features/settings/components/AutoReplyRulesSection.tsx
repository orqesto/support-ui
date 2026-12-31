import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Pencil, Plus, Tags, Trash2 } from 'lucide-react';
import type { AlertState } from '@/features/settings/components/integrations/types';
import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Toggle } from '@/components/ui/Toggle';
import { usePermissions } from '@/hooks/usePermissions';
import { useRuleCheckAi } from '@/features/settings/hooks/useRuleCheckAi';
import { getApiErrorMessage } from '@/lib/errorMessages';
import { logger } from '@/lib/logger';
import { AI_KEY_SETTINGS_PATH } from '@/lib/starterAllowance';
import {
  autoReplyRulesService,
  ruleErrorFields,
  ruleErrorMessage,
  type AutoReplyRule,
} from '@/services/autoReplyRules.service';
import { Permission } from '@/types/roles';
import {
  draftKeywords,
  emptyDraft,
  errorsFromFields,
  hasErrors,
  holdingReplyPayload,
  descriptionPayload,
  descriptionSupported,
  ruleSavedAlert,
  kbMatchFraction,
  validateDraft,
} from './autoReplyRuleForm';
import { RuleRepliesPausedNotice } from './ruleCheckHeld';
import { lookupOrderPayload, lookupOrderSupported } from './autoReplyRuleOrderLookup';
import { AutoReplyRuleEditor, type OrderLookup, type RuleEditing } from './AutoReplyRuleEditor';
import { suggestOnlyPayload } from './autoReplyRuleSuggestOnly';

type Props = {
  /** MANAGE_AUTO_REPLY: workspace admins and moderators. Without it the list is read-only. */
  canManage: boolean;
  /** The workspace's Auto-Reply switch (the Default row): rules send nothing while it is off. */
  autoReplyEnabled: boolean;
  /** Teams on: the mailbox panel is "Teams and automatic replies"; off: "Automatic replies". */
  teamsEnabled?: boolean;
  onShowAlert: (alert: AlertState) => void;
};

/**
 * The meaning check every keyword rule's reply passes (BE ruleMeaningCheck / keywordSendGate): run
 * by the workspace's AI provider; with none set up, or when it cannot run, the reply is held
 * (`question_unchecked`).
 */
export const RULE_CHECK_NOTE =
  "Before a rule's reply is sent, your workspace's AI provider checks that the customer asks what the rule answers and not about a restricted topic. When no AI provider is set up, or the check cannot run, the reply is held for a person and not sent.";

/**
 * Shown when a switched-on rule could reply but the workspace has no AI provider: the meaning check
 * cannot run, so the backend holds every rule reply (`question_unchecked`) and none is sent.
 */
export const NO_AI_PROVIDER_WARNING =
  'No AI provider is set up. Every keyword rule reply is checked by AI before it is sent, so until a provider is set up no rule reply is sent or suggested: each one is held for a person.';
/** A provider is switched on, but its key or settings are missing or cannot be read: the same hold. */
export const UNUSABLE_AI_PROVIDER_WARNING =
  'The AI provider set up for this workspace cannot be used: its key or settings are missing or could not be read. Every keyword rule reply is checked by AI before it is sent, so until this is fixed no rule reply is sent or suggested: each one is held for a person.';

export const AutoReplyRulesSection = ({
  canManage,
  autoReplyEnabled,
  teamsEnabled = true,
  onShowAlert,
}: Props) => {
  const [rules, setRules] = useState<AutoReplyRule[]>([]);
  const [orderLookupAvailable, setOrderLookupAvailable] = useState<boolean>();
  const [showDelivery, setShowDelivery] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editing, setEditing] = useState<RuleEditing | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyRuleId, setBusyRuleId] = useState<number | null>(null);
  const [deleting, setDeleting] = useState<AutoReplyRule | null>(null);
  // Nothing is claimed on an unknown (loading, a failed request, a backend that could not tell).
  const { ai: ruleCheckAi, heldReason } = useRuleCheckAi();
  const { hasPermission } = usePermissions();
  const showDescription = descriptionSupported(rules);
  const showOrderLookup = lookupOrderSupported(rules, orderLookupAvailable);
  const orderLookup: OrderLookup = showOrderLookup ? { available: orderLookupAvailable } : null;
  // A rule that only suggests needs the AI check too: without it nothing is suggested either.
  const rulesInUse = autoReplyEnabled && rules.some((rule) => rule.enabled);
  const noAiForRules = rulesInUse && (ruleCheckAi === 'none' || ruleCheckAi === 'unusable');
  // The AI is usable, but the workspace's AI is paused (a standing state the backend names): the
  // check of every rule reply is refused. Never together with the warning above — `heldReason`
  // is only set for a usable AI.
  // A positive test: anything but a reason in words (an unknown shape included) is not a hold.
  const aiPausedForRules = rulesInUse && typeof heldReason === 'string';

  useEffect(() => {
    let cancelled = false;
    autoReplyRulesService
      .listWithMeta()
      .then((list) => {
        if (cancelled) return;
        setRules(list.rules);
        setOrderLookupAvailable(list.orderLookupAvailable);
        setShowDelivery(list.suggestOnlySupported);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        logger.error('Failed to load auto-reply rules:', err);
        setLoadError(getApiErrorMessage(err) ?? 'Failed to load the keyword rules.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const startCreate = () => setEditing({ ruleId: null, draft: emptyDraft(), errors: {} });
  const startEdit = (rule: AutoReplyRule) =>
    setEditing({
      ruleId: rule.id,
      draft: {
        name: rule.name,
        keywords: rule.keywords,
        keywordInput: '',
        replyText: rule.replyText,
        useKnowledgeBase: rule.useKnowledgeBase,
        kbMatchPercent: String(Math.round(rule.kbMinSimilarity * 100)),
        afterReply: rule.afterReply,
        holdingReply: rule.holdingReply,
        description: rule.description ?? '',
        lookupOrder: rule.lookupOrder === true,
        suggestOnly: rule.suggestOnly === true,
      },
      errors: {},
      savedAfterReply: rule.afterReply,
      savedHoldingReply: rule.holdingReply,
      savedDescription: rule.description ?? null,
      savedLookupOrder: rule.lookupOrder,
      savedSuggestOnly: rule.suggestOnly === true,
    });

  const save = useCallback(async () => {
    if (!editing) return;
    const errors = validateDraft(editing.draft, showOrderLookup, orderLookupAvailable);
    if (hasErrors(errors)) {
      setEditing({ ...editing, errors });
      return;
    }
    const payload = {
      name: editing.draft.name.trim(),
      keywords: draftKeywords(editing.draft),
      replyText: editing.draft.replyText.trim(),
      useKnowledgeBase: editing.draft.useKnowledgeBase,
      // Sent only for a Template + KB rule: a plain rule keeps whatever it has stored.
      ...(editing.draft.useKnowledgeBase && {
        kbMinSimilarity: kbMatchFraction(editing.draft.kbMatchPercent),
      }),
      // A new rule says it; an edit sends it only when the admin changed it (an older backend
      // without the field then sees the same request as before).
      ...((editing.ruleId === null || editing.draft.afterReply !== editing.savedAfterReply) && {
        afterReply: editing.draft.afterReply,
      }),
      ...holdingReplyPayload(
        editing.draft.holdingReply,
        editing.ruleId === null ? undefined : editing.savedHoldingReply
      ),
      // Never from a hidden field (an older backend): the draft then holds nothing typed.
      ...(showDescription &&
        descriptionPayload(
          editing.draft.description,
          editing.ruleId === null ? undefined : editing.savedDescription
        )),
      ...(showOrderLookup &&
        lookupOrderPayload(
          editing.draft.lookupOrder,
          editing.ruleId === null ? undefined : editing.savedLookupOrder
        )),
      ...(showDelivery &&
        suggestOnlyPayload(
          editing.draft.suggestOnly,
          editing.ruleId === null ? undefined : editing.savedSuggestOnly
        )),
    };
    setSaving(true);
    try {
      let stored: AutoReplyRule;
      if (editing.ruleId === null) {
        stored = await autoReplyRulesService.create(payload);
        setRules((prev) => [...prev, stored]);
      } else {
        stored = await autoReplyRulesService.update(editing.ruleId, payload);
        setRules((prev) => prev.map((rule) => (rule.id === stored.id ? stored : rule)));
      }
      setEditing(null);
      // A description an older backend dropped is said, never passed off as saved.
      onShowAlert({
        open: true,
        title: 'Saved',
        ...ruleSavedAlert(payload, stored, showDelivery && editing.draft.suggestOnly),
      });
    } catch (err) {
      const fieldErrors = errorsFromFields(
        ruleErrorFields(err),
        ruleErrorMessage(err),
        editing.draft.replyText.trim() !== ''
      );
      if (hasErrors(fieldErrors)) {
        setEditing({ ...editing, errors: fieldErrors });
      } else {
        logger.error('Failed to save auto-reply rule:', err);
        onShowAlert({
          open: true,
          title: 'Save failed',
          description: getApiErrorMessage(err) ?? 'Could not save the rule.',
          variant: 'error',
        });
      }
    } finally {
      setSaving(false);
    }
  }, [editing, onShowAlert, showDescription, showOrderLookup, orderLookupAvailable, showDelivery]);

  const toggle = async (rule: AutoReplyRule, enabled: boolean) => {
    setBusyRuleId(rule.id);
    try {
      const updated = await autoReplyRulesService.update(rule.id, { enabled });
      setRules((prev) => prev.map((row) => (row.id === updated.id ? updated : row)));
    } catch (err) {
      logger.error('Failed to switch auto-reply rule:', err);
      onShowAlert({
        open: true,
        title: 'Save failed',
        description: getApiErrorMessage(err) ?? 'Could not switch the rule.',
        variant: 'error',
      });
    } finally {
      setBusyRuleId(null);
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    const target = deleting;
    setDeleting(null);
    setBusyRuleId(target.id);
    try {
      await autoReplyRulesService.remove(target.id);
      setRules((prev) => prev.filter((rule) => rule.id !== target.id));
      if (editing?.ruleId === target.id) setEditing(null);
    } catch (err) {
      logger.error('Failed to delete auto-reply rule:', err);
      onShowAlert({
        open: true,
        title: 'Delete failed',
        description: getApiErrorMessage(err) ?? 'Could not delete the rule.',
        variant: 'error',
      });
    } finally {
      setBusyRuleId(null);
    }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap gap-2 justify-between items-start">
          <div className="min-w-0">
            <CardTitle className="flex gap-2 items-center">
              <Tags className="w-5 h-5" />
              Keyword rules (your canned replies)
            </CardTitle>
            <p className="mt-1 text-xs text-muted-foreground">
              Sends a prepared reply when a new email contains one of a rule&apos;s keywords, then
              resolves it (or, if the rule says so, sets it to wait for the customer or keeps it
              with the team) and labels it <strong>autoReplied</strong>. A message that matches more
              than one rule gets no automatic reply at all, not even from the AI, so a keyword can
              belong to only one rule.
              {showDelivery &&
                ' A rule set to “Only suggest the reply” never sends: its reply waits on the thread as a draft.'}{' '}
              Automatic replies switched off for a mailbox
              {teamsEnabled ? ' on a team' : ''} (Integrations → the mailbox →{' '}
              {teamsEnabled ? 'Teams and automatic replies' : 'Automatic replies'}) stop the rules
              for that mailbox&apos;s mail too. {RULE_CHECK_NOTE}
            </p>
          </div>
          {canManage && !editing && (
            <Button type="button" size="sm" onClick={startCreate} disabled={loading}>
              <Plus className="mr-1 w-4 h-4" />
              Add rule
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {!autoReplyEnabled && (
          <Alert variant="warning">
            Automatic email replies are off, so no rule sends anything. Turn on &quot;Automatic
            email replies&quot; above (or for a team) and the rules apply.
          </Alert>
        )}
        {noAiForRules && (
          // A notice that stays, with a link in it: a labelled status, not an interrupting alert.
          <Alert variant="warning" role="status" label="Keyword rule replies are held">
            {ruleCheckAi === 'unusable' ? UNUSABLE_AI_PROVIDER_WARNING : NO_AI_PROVIDER_WARNING}{' '}
            {hasPermission(Permission.MANAGE_INTEGRATIONS) ? (
              <Link to={AI_KEY_SETTINGS_PATH} className="font-medium underline">
                {ruleCheckAi === 'unusable' ? 'Check the AI provider' : 'Set up an AI provider'}
              </Link>
            ) : ruleCheckAi === 'unusable' ? (
              'Ask a workspace admin to check it.'
            ) : (
              'Ask a workspace admin to set one up.'
            )}
          </Alert>
        )}
        {aiPausedForRules && <RuleRepliesPausedNotice reason={heldReason} />}
        {loadError && <Alert variant="danger">{loadError}</Alert>}
        {editing?.ruleId === null && (
          <AutoReplyRuleEditor
            editing={editing}
            saving={saving}
            showDescription={showDescription}
            orderLookup={orderLookup}
            showDelivery={showDelivery}
            onChange={(draft) => setEditing({ ...editing, draft, errors: {} })}
            onSave={() => void save()}
            onCancel={() => setEditing(null)}
          />
        )}
        {loading ? (
          <p className="py-4 text-sm text-center text-muted-foreground">Loading rules…</p>
        ) : rules.length === 0 ? (
          editing?.ruleId !== null && (
            <p className="py-4 text-sm text-center text-muted-foreground">
              No keyword rules yet.
              {canManage ? ' Add one to answer common questions automatically.' : ''}
            </p>
          )
        ) : (
          <ul className="rounded-md border divide-y" aria-label="Keyword rules">
            {rules.map((rule) =>
              editing?.ruleId === rule.id ? (
                <li key={rule.id} className="p-2">
                  <AutoReplyRuleEditor
                    editing={editing}
                    saving={saving}
                    showDescription={showDescription}
                    orderLookup={orderLookup}
                    showDelivery={showDelivery}
                    onChange={(draft) => setEditing({ ...editing, draft, errors: {} })}
                    onSave={() => void save()}
                    onCancel={() => setEditing(null)}
                  />
                </li>
              ) : (
                <li
                  key={rule.id}
                  className={`flex flex-col gap-2 px-3 py-3 sm:flex-row sm:items-start ${rule.enabled ? '' : 'opacity-60'}`}
                >
                  <div className="flex-1 space-y-1.5 min-w-0">
                    <div className="flex gap-2 items-center">
                      <span className="text-sm font-medium truncate">{rule.name}</span>
                      {rule.useKnowledgeBase && (
                        <Badge variant="warning">
                          Template + KB · {Math.round(rule.kbMinSimilarity * 100)}%
                        </Badge>
                      )}
                      {rule.suggestOnly && <Badge variant="warning">Suggests only</Badge>}
                      {rule.afterReply === 'pending' && (
                        <Badge variant="secondary">Waits for customer</Badge>
                      )}
                      {rule.afterReply === 'keep_open' && (
                        <Badge variant="secondary">Stays with team</Badge>
                      )}
                      {rule.holdingReply && <Badge variant="secondary">Holding reply</Badge>}
                      {rule.lookupOrder && <Badge variant="secondary">Order details</Badge>}
                      {!rule.enabled && <Badge variant="secondary">Off</Badge>}
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {rule.keywords.map((keyword) => (
                        <Badge key={keyword} variant="default">
                          {keyword}
                        </Badge>
                      ))}
                    </div>
                    {rule.ignoredKeywords.length > 0 && (
                      <p className="text-xs text-warning">
                        Ignored, too short or too common:{' '}
                        {rule.ignoredKeywords.map((keyword) => `"${keyword}"`).join(', ')}. Edit the
                        rule and use a more specific word or a phrase.
                      </p>
                    )}
                    <p className="text-xs whitespace-pre-line break-words line-clamp-2 text-muted-foreground">
                      {rule.replyText}
                    </p>
                  </div>
                  {canManage && (
                    <div className="flex gap-1 items-center shrink-0">
                      <Toggle
                        checked={rule.enabled}
                        disabled={busyRuleId === rule.id || saving}
                        ariaLabel={`${rule.enabled ? 'Turn off' : 'Turn on'} rule ${rule.name}`}
                        onChange={(next) => void toggle(rule, next)}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={`Edit rule ${rule.name}`}
                        disabled={busyRuleId === rule.id || editing !== null}
                        onClick={() => startEdit(rule)}
                      >
                        <Pencil className="w-4 h-4" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={`Delete rule ${rule.name}`}
                        disabled={busyRuleId === rule.id}
                        onClick={() => setDeleting(rule)}
                      >
                        <Trash2 className="w-4 h-4 text-destructive" />
                      </Button>
                    </div>
                  )}
                </li>
              )
            )}
          </ul>
        )}
      </CardContent>
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        onConfirm={() => void confirmDelete()}
        title="Delete this rule?"
        description={
          deleting
            ? `"${deleting.name}" stops answering. Replies it already sent stay in their threads.`
            : ''
        }
        confirmText="Delete"
        variant="danger"
      />
    </Card>
  );
};
