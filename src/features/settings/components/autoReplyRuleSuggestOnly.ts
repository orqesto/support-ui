/**
 * A keyword rule's own state (owner 2026-12-29): send its reply, or only suggest it. Suggest only is
 * "Check only" for one rule — every check runs and the reply is kept as the thread's draft.
 */
export type RuleDelivery = 'send' | 'suggest';

export const RULE_DELIVERY_LABEL = 'When this rule matches';

export const RULE_DELIVERY_OPTIONS: { value: RuleDelivery; label: string; help: string }[] = [
  {
    value: 'send',
    label: 'Send the reply',
    help: 'The reply is emailed to the customer once it passes every check. In "Check only" mode it is kept as a draft instead.',
  },
  {
    value: 'suggest',
    label: 'Only suggest the reply',
    help: 'The reply is kept as the draft on the thread for a person to send. This rule never emails the customer on its own, and no AI reply is sent for the same email.',
  },
];

/** Under "After the reply": the setting is kept, and used only once the rule sends. */
export const AFTER_REPLY_SUGGEST_ONLY_HELP =
  'Used only when this rule sends its reply. A suggested reply leaves the thread as it is.';

export const ruleDelivery = (suggestOnly: boolean): RuleDelivery =>
  suggestOnly ? 'suggest' : 'send';

/** The `suggestOnly` part of a save: always on create, on an edit only when it changed. */
export const suggestOnlyPayload = (
  suggestOnly: boolean,
  /** The rule's stored value; undefined for a new rule. */
  saved: boolean | undefined
): { suggestOnly?: boolean } =>
  saved === undefined || suggestOnly !== saved ? { suggestOnly } : {};
