import { Plus, X } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Disclosure } from '@/components/ui/Disclosure';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Textarea } from '@/components/ui/Textarea';
import { Toggle } from '@/components/ui/Toggle';
import type { AfterReply } from '@/services/autoReplyRules.service';
import {
  addKeywords,
  AFTER_REPLY_OPTIONS,
  KB_ANSWER_PLACEHOLDER,
  KB_MATCH_PERCENT_DEFAULT,
  KB_MATCH_PERCENT_MAX,
  KB_MATCH_PERCENT_MIN,
  type RuleDraft,
  type RuleDraftErrors,
} from './autoReplyRuleForm';
import { AutoReplyRuleDeliveryField } from './AutoReplyRuleDeliveryField';
import { AFTER_REPLY_SUGGEST_ONLY_HELP } from './autoReplyRuleSuggestOnly';
import { AutoReplyRuleDescriptionField, HoldingReplyField } from './AutoReplyRuleDescriptionField';
import { AutoReplyRuleOrderLookupField } from './AutoReplyRuleOrderLookupField';
import { ReplyPlaceholders } from './AutoReplyRulePlaceholders';

/** The rule being written: its draft, its errors, and what is stored (an update sends changes only). */
export type RuleEditing = {
  ruleId: number | null;
  draft: RuleDraft;
  errors: RuleDraftErrors;
  /** The rule's stored "After the reply": an update sends the field only when it changed. */
  savedAfterReply?: AfterReply;
  /** The rule's stored "Holding reply": an update sends the field only when it changed. */
  savedHoldingReply?: boolean;
  /** The rule's stored description: an update sends the field only when it changed. */
  savedDescription?: string | null;
  /** The rule's stored "order details": an update sends the field only when it changed. */
  savedLookupOrder?: boolean;
  /** The rule's stored "suggest only": an update sends the field only when it changed. */
  savedSuggestOnly?: boolean;
};

/** null = the backend has no order details setting (no checkbox); else the list's flag. */
export type OrderLookup = { available?: boolean } | null;

/** The form of one keyword rule: a new one (`ruleId: null`) or the one being edited. */
export const AutoReplyRuleEditor = ({
  editing,
  saving,
  showDescription,
  orderLookup,
  showDelivery,
  onChange,
  onSave,
  onCancel,
}: {
  editing: RuleEditing;
  saving: boolean;
  /** The backend stores descriptions (descriptionSupported): else no field is shown. */
  showDescription: boolean;
  orderLookup: OrderLookup;
  /** The backend stores "suggest only": else the choice is not offered. */
  showDelivery: boolean;
  onChange: (draft: RuleDraft) => void;
  onSave: () => void;
  onCancel: () => void;
}) => {
  const { draft, errors } = editing;
  const commitKeywordInput = () =>
    onChange({
      ...draft,
      keywords: addKeywords(draft.keywords, draft.keywordInput),
      keywordInput: '',
    });
  return (
    <div className="p-3 space-y-3 rounded-md border bg-muted/30" data-testid="auto-reply-rule-form">
      <Input
        label="Name (optional)"
        placeholder="e.g. Refund policy"
        value={draft.name}
        error={errors.name}
        disabled={saving}
        onChange={(ev) => onChange({ ...draft, name: ev.target.value })}
      />
      <div className="space-y-2">
        <div className="flex gap-2 items-end">
          <div className="flex-1 min-w-0">
            <Input
              label="Keywords"
              placeholder="Type a keyword and press Enter"
              value={draft.keywordInput}
              error={errors.keywords}
              disabled={saving}
              onChange={(ev) => onChange({ ...draft, keywordInput: ev.target.value })}
              onKeyDown={(ev) => {
                if (ev.key === 'Enter' || ev.key === ',') {
                  ev.preventDefault();
                  commitKeywordInput();
                }
              }}
            />
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={saving || !draft.keywordInput.trim()}
            onClick={commitKeywordInput}
            className={errors.keywords ? 'mb-6' : undefined}
          >
            <Plus className="mr-1 w-3 h-3" />
            Add
          </Button>
        </div>
        {draft.keywords.length > 0 && (
          <ul className="flex flex-wrap gap-1.5" aria-label="Keywords">
            {draft.keywords.map((keyword) => (
              <li key={keyword}>
                <Badge variant="secondary" className="gap-1 items-center">
                  {keyword}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={`Remove keyword ${keyword}`}
                    disabled={saving}
                    onClick={() =>
                      onChange({
                        ...draft,
                        keywords: draft.keywords.filter((kw) => kw !== keyword),
                      })
                    }
                    className="p-0 ml-0.5 w-4 h-4 hover:bg-transparent"
                  >
                    <X className="w-3 h-3" />
                  </Button>
                </Badge>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-muted-foreground">
          Matches whole words in the subject or the message, in any letter case, and words that
          continue them (refund → refunds, возврат → возврата). A word whose ending changes (почта →
          почты) needs that form too. Add the word in each language your customers write in. A
          keyword needs at least 3 characters (an acronym in capitals, like TV, is fine) and must
          not be a word most emails contain (order, hello, заказ): a rule replies on its own. Use a
          specific word or a phrase ("order status").
        </p>
      </div>
      <div className="space-y-2">
        <Toggle
          checked={draft.useKnowledgeBase}
          disabled={saving}
          label="Add an answer from the knowledge base"
          ariaDescribedBy="auto-reply-rule-kb-help"
          onChange={(next) => onChange({ ...draft, useKnowledgeBase: next })}
        />
        <p id="auto-reply-rule-kb-help" className="text-xs text-muted-foreground">
          {draft.useKnowledgeBase ? (
            <>
              The reply text is a template: the answer goes where{' '}
              <code>{KB_ANSWER_PLACEHOLDER}</code> stands, or after the text. It is sent only when
              the question matches the knowledge base at least as closely as the match set under
              Advanced; otherwise nothing is sent and the email stays with the team.
            </>
          ) : (
            'Off: the reply text is sent exactly as written.'
          )}
        </p>
      </div>
      {draft.useKnowledgeBase && (
        <Disclosure
          title="Advanced"
          summary={`Match strictness: ${
            draft.kbMatchPercent.trim() === String(KB_MATCH_PERCENT_DEFAULT) ? 'standard' : 'custom'
          }`}
          openOnce={!!errors.kbMinSimilarity}
        >
          <div className="space-y-1 max-w-xs">
            <Input
              label="Knowledge base match (%)"
              type="number"
              inputMode="numeric"
              min={KB_MATCH_PERCENT_MIN}
              max={KB_MATCH_PERCENT_MAX}
              step={1}
              value={draft.kbMatchPercent}
              error={errors.kbMinSimilarity}
              disabled={saving}
              onChange={(ev) => onChange({ ...draft, kbMatchPercent: ev.target.value })}
            />
            <p className="text-xs text-muted-foreground">
              How closely the question must match an answer in the knowledge base (
              {KB_MATCH_PERCENT_MIN}–{KB_MATCH_PERCENT_MAX}%, default {KB_MATCH_PERCENT_DEFAULT}).
              Lower answers more paraphrased questions; higher answers only close wordings.
            </p>
          </div>
        </Disclosure>
      )}
      <Textarea
        label={draft.useKnowledgeBase ? 'Reply template' : 'Reply text'}
        placeholder={
          draft.useKnowledgeBase
            ? `Hello,\n\n${KB_ANSWER_PLACEHOLDER}\n\nKind regards`
            : 'The reply the customer gets'
        }
        rows={5}
        value={draft.replyText}
        error={errors.replyText}
        disabled={saving}
        onChange={(ev) => onChange({ ...draft, replyText: ev.target.value })}
      />
      <ReplyPlaceholders
        draft={draft}
        saving={saving}
        orderLookup={orderLookup !== null}
        onChange={onChange}
      />
      {orderLookup && (
        <AutoReplyRuleOrderLookupField
          checked={draft.lookupOrder}
          replyText={draft.replyText}
          orderLookupAvailable={orderLookup.available}
          error={errors.lookupOrder}
          disabled={saving}
          onChange={(next) => onChange({ ...draft, ...next })}
        />
      )}
      {showDelivery && (
        <AutoReplyRuleDeliveryField
          suggestOnly={draft.suggestOnly}
          error={errors.suggestOnly}
          disabled={saving}
          onChange={(next) => onChange({ ...draft, suggestOnly: next })}
        />
      )}
      <div className="max-w-xs">
        <Select
          label="After the reply"
          options={AFTER_REPLY_OPTIONS}
          value={draft.afterReply}
          error={errors.afterReply}
          hint={
            showDelivery && draft.suggestOnly
              ? AFTER_REPLY_SUGGEST_ONLY_HELP
              : AFTER_REPLY_OPTIONS.find((option) => option.value === draft.afterReply)?.help
          }
          disabled={saving}
          onChange={(next) =>
            onChange({ ...draft, afterReply: next === 'pending' ? 'pending' : 'resolve' })
          }
        />
      </div>
      <HoldingReplyField
        checked={draft.holdingReply}
        error={errors.holdingReply}
        disabled={saving}
        onChange={(next) => onChange({ ...draft, holdingReply: next })}
      />
      {showDescription && (
        <AutoReplyRuleDescriptionField
          value={draft.description}
          error={errors.description}
          disabled={saving}
          onChange={(next) => onChange({ ...draft, description: next })}
        />
      )}
      <div className="flex flex-wrap gap-2 justify-end">
        <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={onCancel}>
          Cancel
        </Button>
        <Button type="button" size="sm" isLoading={saving} onClick={onSave}>
          {editing.ruleId === null ? 'Add rule' : 'Save rule'}
        </Button>
      </div>
    </div>
  );
};
