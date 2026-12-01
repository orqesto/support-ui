import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import {
  CUSTOMER_NAME_PLACEHOLDER,
  FIRST_NAME_PLACEHOLDER,
  hasNamePlaceholder,
  insertKbPlaceholder,
  insertNamePlaceholder,
  KB_ANSWER_PLACEHOLDER,
  type RuleDraft,
} from './autoReplyRuleForm';
import { ORDER_STATUS_PLACEHOLDER } from './autoReplyRuleOrderLookup';

/** The placeholders a rule's reply can use, and the buttons that insert them (out of the section, at its length limit). */
export const ReplyPlaceholders = ({
  draft,
  saving,
  orderLookup,
  onChange,
}: {
  draft: RuleDraft;
  saving: boolean;
  /** The backend has "Add the customer's order details": {{order_status}} is listed. */
  orderLookup: boolean;
  onChange: (draft: RuleDraft) => void;
}) => (
  <>
    <p className="text-xs text-muted-foreground" data-testid="auto-reply-rule-placeholders">
      To greet the customer by name, use <code>{CUSTOMER_NAME_PLACEHOLDER}</code>{' '}
      (&quot;customer&quot; when the name is unknown; <code>{'{{customer_name|there}}'}</code> uses
      your own word) or <code>{FIRST_NAME_PLACEHOLDER}</code> for the first name, and{' '}
      <code>{'{thread_id}'}</code> for the thread&apos;s number. A rule&apos;s reply is not sent by
      an agent, so agent placeholders cannot be used, nor <code>{'{ticket_id}'}</code> (the first
      email has no ticket yet).
      {orderLookup && (
        <>
          {' '}
          <code>{ORDER_STATUS_PLACEHOLDER}</code> adds the customer&apos;s order details (with the
          box below ticked).
        </>
      )}
    </p>
    <div className="flex flex-wrap gap-2">
      {!hasNamePlaceholder(draft.replyText) && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={saving}
          onClick={() => onChange({ ...draft, replyText: insertNamePlaceholder(draft.replyText) })}
        >
          <Plus className="mr-1 w-3 h-3" />
          Insert {CUSTOMER_NAME_PLACEHOLDER}
        </Button>
      )}
      {draft.useKnowledgeBase && !draft.replyText.includes(KB_ANSWER_PLACEHOLDER) && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={saving}
          onClick={() => onChange({ ...draft, replyText: insertKbPlaceholder(draft.replyText) })}
        >
          <Plus className="mr-1 w-3 h-3" />
          Insert {KB_ANSWER_PLACEHOLDER}
        </Button>
      )}
    </div>
  </>
);
