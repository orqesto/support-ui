import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import {
  hasOrderPlaceholder,
  insertOrderPlaceholder,
  ORDER_LOOKUP_HELP,
  ORDER_LOOKUP_LABEL,
  ORDER_LOOKUP_UNAVAILABLE,
  orderPlaceholderLeft,
  removeOrderPlaceholder,
} from './autoReplyRuleOrderLookup';

/**
 * "Add the customer's order details": ticking adds `{{order_status}}` to the reply; unticking never
 * deletes the admin's text — it says the placeholder must go and offers to remove it. With no lookup
 * allowed to answer customers the box can't be ticked (the reply would never send); a rule already
 * ticked can still be unticked. Unknown availability blocks nothing.
 */
export const AutoReplyRuleOrderLookupField = ({
  checked,
  replyText,
  orderLookupAvailable,
  error,
  disabled,
  onChange,
}: {
  checked: boolean;
  replyText: string;
  /** The list's flag: false → no lookup may answer customers; undefined → nothing is said. */
  orderLookupAvailable?: boolean;
  error?: string;
  disabled: boolean;
  onChange: (next: { lookupOrder: boolean; replyText: string }) => void;
}) => {
  const unavailable = orderLookupAvailable === false;
  const describedBy = [
    error && 'auto-reply-rule-order-error',
    'auto-reply-rule-order-help',
    unavailable && 'auto-reply-rule-order-unavailable',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <div className="space-y-1" data-testid="auto-reply-rule-order-lookup">
      <Checkbox
        id="auto-reply-rule-order"
        label={ORDER_LOOKUP_LABEL}
        checked={checked}
        disabled={disabled || (unavailable && !checked)}
        error={error}
        aria-describedby={describedBy}
        onChange={(event) => {
          const next = event.target.checked;
          if (next && unavailable) return; // disabled; also refuse a tick that gets past it
          onChange({
            lookupOrder: next,
            replyText: next ? insertOrderPlaceholder(replyText) : replyText,
          });
        }}
      />
      <p id="auto-reply-rule-order-help" className="text-xs text-muted-foreground">
        {ORDER_LOOKUP_HELP}
      </p>
      {unavailable && (
        <p
          id="auto-reply-rule-order-unavailable"
          className="text-xs text-warning"
          data-testid="order-lookup-unavailable"
        >
          {ORDER_LOOKUP_UNAVAILABLE}
        </p>
      )}
      {!checked && hasOrderPlaceholder(replyText) && (
        <div className="flex flex-wrap gap-2 items-center text-xs text-warning" role="status">
          <span>{orderPlaceholderLeft(orderLookupAvailable)}</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled}
            onClick={() =>
              onChange({ lookupOrder: false, replyText: removeOrderPlaceholder(replyText) })
            }
          >
            Remove placeholder
          </Button>
        </div>
      )}
    </div>
  );
};
