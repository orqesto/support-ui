import { Select } from '@/components/ui/Select';
import {
  RULE_DELIVERY_LABEL,
  RULE_DELIVERY_OPTIONS,
  ruleDelivery,
} from './autoReplyRuleSuggestOnly';

/** "When this rule matches": send its reply, or only suggest it to a person. */
export const AutoReplyRuleDeliveryField = ({
  suggestOnly,
  error,
  disabled,
  onChange,
}: {
  suggestOnly: boolean;
  error?: string;
  disabled: boolean;
  onChange: (suggestOnly: boolean) => void;
}) => {
  const value = ruleDelivery(suggestOnly);
  return (
    <div className="max-w-xs">
      <Select
        label={RULE_DELIVERY_LABEL}
        options={RULE_DELIVERY_OPTIONS}
        value={value}
        error={error}
        hint={RULE_DELIVERY_OPTIONS.find((option) => option.value === value)?.help}
        disabled={disabled}
        onChange={(next) => onChange(next === 'suggest')}
      />
    </div>
  );
};
