import { Input } from '@/components/ui/Input';
import { Toggle } from '@/components/ui/Toggle';
import {
  HOLDING_REPLY_HELP_OFF,
  HOLDING_REPLY_HELP_ON,
  HOLDING_REPLY_LABEL,
  RULE_DESCRIPTION_HELP,
  RULE_DESCRIPTION_LABEL,
  RULE_DESCRIPTION_MAX,
} from './autoReplyRuleForm';

/** The rule's one-sentence description: with it the rule also answers emails that mean this. */
export const AutoReplyRuleDescriptionField = ({
  value,
  error,
  disabled,
  onChange,
}: {
  value: string;
  error?: string;
  disabled: boolean;
  onChange: (next: string) => void;
}) => (
  <div className="space-y-1">
    <Input
      label={RULE_DESCRIPTION_LABEL}
      value={value}
      maxLength={RULE_DESCRIPTION_MAX}
      error={error}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
    />
    <p className="flex gap-3 justify-between text-xs text-muted-foreground">
      <span>{RULE_DESCRIPTION_HELP}</span>
      <span className="flex-none tabular-nums" data-testid="rule-description-count">
        {value.length}/{RULE_DESCRIPTION_MAX}
      </span>
    </p>
  </div>
);

/** The rule's "Holding reply" switch (moved out of the section, which is at its length limit). */
export const HoldingReplyField = ({
  checked,
  error,
  disabled,
  onChange,
}: {
  checked: boolean;
  error?: string;
  disabled: boolean;
  onChange: (next: boolean) => void;
}) => (
  <div className="space-y-1">
    <Toggle
      checked={checked}
      disabled={disabled}
      label={HOLDING_REPLY_LABEL}
      ariaDescribedBy="auto-reply-rule-holding-help"
      onChange={onChange}
    />
    <p id="auto-reply-rule-holding-help" className="text-xs text-muted-foreground">
      {checked ? HOLDING_REPLY_HELP_ON : HOLDING_REPLY_HELP_OFF}
    </p>
    {error && (
      <p className="text-xs text-destructive" role="alert">
        {error}
      </p>
    )}
  </div>
);
