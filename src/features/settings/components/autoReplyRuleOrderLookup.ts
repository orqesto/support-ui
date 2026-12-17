/**
 * Keyword rule "Add the customer's order details" (BE lookupOrder): the reply carries the order's
 * details where `{{order_status}}` stands. The pure half: placeholder edits, the save payload and
 * whether the backend has the setting at all.
 */

/** Where the order details go in the reply (the backend's placeholder). */
export const ORDER_STATUS_PLACEHOLDER = '{{order_status}}';
const ORDER_STATUS = /\{\{\s*order_status\s*\}\}/iu;

export const ORDER_LOOKUP_LABEL = "Add the customer's order details";
export const ORDER_LOOKUP_HELP =
  "Looks up the order by the number in the email, or by the sender's email when they have exactly one recent order. If the order can't be found for sure, the reply is kept as a suggestion and never sent.";
export const ORDER_LOOKUP_UNAVAILABLE =
  'No order lookup is allowed to answer customers yet — set one up under Lookups.';
export const ORDER_PLACEHOLDER_LEFT = `${ORDER_STATUS_PLACEHOLDER} is filled only when "${ORDER_LOOKUP_LABEL}" is ticked. Remove it from the reply, or tick the box again.`;
/** The same, when no lookup may answer customers: the box can't be ticked, so only removal is offered. */
export const ORDER_PLACEHOLDER_LEFT_NO_TICK = `${ORDER_STATUS_PLACEHOLDER} is filled only when "${ORDER_LOOKUP_LABEL}" is ticked. Remove it from the reply.`;

/** The placeholder-left text: "tick the box again" only while ticking is possible (unknown = possible). */
export const orderPlaceholderLeft = (orderLookupAvailable: boolean | undefined): string =>
  orderLookupAvailable === false ? ORDER_PLACEHOLDER_LEFT_NO_TICK : ORDER_PLACEHOLDER_LEFT;
export const ORDER_PLACEHOLDER_MISSING = `The reply needs ${ORDER_STATUS_PLACEHOLDER} where the order details go. Add it, or untick "${ORDER_LOOKUP_LABEL}".`;

export const hasOrderPlaceholder = (text: string): boolean => ORDER_STATUS.test(text);

/** The reply with the placeholder on its own paragraph at the end; unchanged when it is there. */
export const insertOrderPlaceholder = (text: string): string => {
  if (hasOrderPlaceholder(text)) return text;
  return text.trim()
    ? `${text.trimEnd()}\n\n${ORDER_STATUS_PLACEHOLDER}`
    : ORDER_STATUS_PLACEHOLDER;
};

/** The reply without the placeholder (an explicit click, never on untick); blank runs collapse. */
export const removeOrderPlaceholder = (text: string): string =>
  text
    .replace(new RegExp(`[ \\t]*${ORDER_STATUS.source}[ \\t]*`, 'giu'), '')
    .replace(/\n{3,}/gu, '\n\n')
    .trim();

/** The two refusals the backend repeats (400 on replyText); none while the setting is hidden. */
export const orderLookupError = (
  lookupOrder: boolean,
  replyText: string,
  supported: boolean,
  /** The list's flag; false → the box can't be ticked, so the refusal doesn't offer it. */
  orderLookupAvailable?: boolean
): string | undefined => {
  if (!supported) return undefined;
  const has = hasOrderPlaceholder(replyText);
  if (lookupOrder && !has) return ORDER_PLACEHOLDER_MISSING;
  if (!lookupOrder && has) return orderPlaceholderLeft(orderLookupAvailable);
  return undefined;
};

/**
 * Does the backend have the setting? Its rows say (an older one sends no `lookupOrder` key), or
 * the list's `orderLookupAvailable` flag, which only a newer backend sends. With neither, the box
 * is hidden: an older backend would drop the setting and mail the placeholder word for word.
 */
export const lookupOrderSupported = (
  rules: readonly { lookupOrder?: boolean }[],
  orderLookupAvailable: boolean | undefined
): boolean =>
  typeof orderLookupAvailable === 'boolean' || rules.some((rule) => rule.lookupOrder !== undefined);

/** The `lookupOrder` part of a save: always on create, on an edit only when it changed. */
export const lookupOrderPayload = (
  lookupOrder: boolean,
  /** The rule's stored value; undefined for a new rule. */
  saved: boolean | undefined
): { lookupOrder?: boolean } =>
  saved === undefined || lookupOrder !== saved ? { lookupOrder } : {};
