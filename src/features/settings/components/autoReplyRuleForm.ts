import type { AfterReply } from '@/services/autoReplyRules.service';
import { orderLookupError } from './autoReplyRuleOrderLookup';

/**
 * Keyword auto-reply rule form — the pure half: adding keywords from what was typed, and the inline
 * validation the backend repeats (a rule needs at least one keyword and a reply text).
 */

export const KEYWORDS_PER_RULE_MAX = 50;
export const KEYWORD_MAX_LENGTH = 100;
/** Same minimum as the backend (keywordTooCommon). Common words are refused by the backend (400 on keywords). */
export const KEYWORD_MIN_LENGTH = 3;
/** A two-character keyword in capitals is an acronym (TV, EU); the backend refuses OK, HI and co. */
const ACRONYM = /^(?=.*\p{Lu})[\p{Lu}\p{N}]{2}$/u;
const tooShort = (keyword: string): boolean => {
  const clean = keyword.trim();
  return !ACRONYM.test(clean) && [...clean].length < KEYWORD_MIN_LENGTH;
};

export type RuleDraft = {
  name: string;
  keywords: string[];
  keywordInput: string;
  replyText: string;
  /** Template + knowledge base: an answer from the KB goes in at {{kb_answer}}. */
  useKnowledgeBase: boolean;
  /** Template + KB: the knowledge base match, in whole percent as typed (80–99). */
  kbMatchPercent: string;
  /** After the reply is sent: resolve the thread (the default) or wait for the customer. */
  afterReply: AfterReply;
  /** A holding reply: the team still answers, so the check sends it for any message on the topic. */
  holdingReply: boolean;
  /** What the rule covers, as typed; empty = keywords only. */
  description: string;
  /** Add the customer's order details at {{order_status}} (shown only when the backend has it). */
  lookupOrder: boolean;
  /** The checked reply is only kept as the thread's draft (shown only when the backend has it). */
  suggestOnly: boolean;
};

export type RuleDraftErrors = {
  keywords?: string;
  replyText?: string;
  name?: string;
  kbMinSimilarity?: string;
  afterReply?: string;
  holdingReply?: string;
  description?: string;
  lookupOrder?: string;
  suggestOnly?: string;
};

export const KB_MATCH_PERCENT_MIN = 80;
export const KB_MATCH_PERCENT_MAX = 99;
export const KB_MATCH_PERCENT_DEFAULT = 87;
const KB_MATCH_RANGE_MESSAGE = `Enter a whole number from ${KB_MATCH_PERCENT_MIN} to ${KB_MATCH_PERCENT_MAX}.`;

/** The typed percent as the fraction the backend stores, or null when it is not a valid one. */
export const kbMatchFraction = (typed: string): number | null => {
  const value = Number(typed.trim());
  if (!Number.isInteger(value) || value < KB_MATCH_PERCENT_MIN || value > KB_MATCH_PERCENT_MAX)
    return null;
  return value / 100;
};

export const emptyDraft = (): RuleDraft => ({
  name: '',
  keywords: [],
  keywordInput: '',
  replyText: '',
  useKnowledgeBase: false,
  kbMatchPercent: String(KB_MATCH_PERCENT_DEFAULT),
  afterReply: 'resolve',
  holdingReply: false,
  description: '',
  lookupOrder: false,
  suggestOnly: false,
});

export const RULE_DESCRIPTION_LABEL = 'What this rule covers (one sentence)';
export const RULE_DESCRIPTION_HELP =
  'With a description, this rule also answers emails that mean this, in any language, even without a keyword. Leave empty to match keywords only.';
/** The backend's limit (autoReplyRulesService RULE_DESCRIPTION_MAX_LENGTH). */
export const RULE_DESCRIPTION_MAX = 200;
const RULE_DESCRIPTION_NOT_ACCEPTED = `The description was not accepted: one sentence of text, at most ${RULE_DESCRIPTION_MAX} characters.`;
const RULE_DESCRIPTION_TOO_LONG = `The description can be at most ${RULE_DESCRIPTION_MAX} characters.`;

/** The description as the backend stores it: one line, trimmed; empty → null. */
export const ruleDescriptionValue = (typed: string): string | null =>
  typed.replace(/\s+/gu, ' ').trim() || null;

/**
 * The `description` part of a save (FE/BE skew, as holdingReplyPayload). A new rule sends it only
 * when written; an edit only when the admin changed it — null clears it.
 */
export const descriptionPayload = (
  typed: string,
  /** The rule's stored value; undefined for a new rule. */
  saved: string | null | undefined
): { description?: string | null } => {
  const description = ruleDescriptionValue(typed);
  const changed =
    saved === undefined ? description !== null : description !== ruleDescriptionValue(saved ?? '');
  return changed ? { description } : {};
};

/**
 * Does the backend store descriptions? Its rows say: an older one sends no `description` key, and
 * the form then shows no field (a control that silently does nothing). With no rule to read it
 * off, the field is shown — and a save whose answer lacks the key says so (descriptionNotStored).
 */
export const descriptionSupported = (rules: readonly { description?: string | null }[]): boolean =>
  rules.length === 0 || rules.some((rule) => rule.description !== undefined);

/** A description was sent and the saved rule came back without the field: an older backend. */
export const descriptionNotStored = (
  payload: { description?: string | null },
  saved: { description?: string | null }
): boolean => typeof payload.description === 'string' && saved.description === undefined;
/**
 * What a save says: "saved", or what an older backend dropped. "Only suggest" first: without it the
 * rule SENDS its reply to customers (a backend rolled back while the form was open).
 * `formSuggestsOnly` is what the FORM shows, not what was sent: an edit that leaves the choice as
 * it was sends no `suggestOnly` (suggestOnlyPayload), and the rule that comes back without it
 * sends all the same.
 */
export const ruleSavedAlert = (
  payload: { description?: string | null; suggestOnly?: boolean },
  saved: { description?: string | null; suggestOnly?: boolean },
  formSuggestsOnly: boolean
): { description: string; variant: 'success' | 'warning' } => {
  if (formSuggestsOnly && saved.suggestOnly !== true) {
    // No field at all: an older server. `false` after a save that sent no choice (an edit that
    // left it alone): someone switched it back while this form was open. `false` after a save
    // that SENT "only suggest": it was not kept, whoever or whatever undid it.
    const description =
      saved.suggestOnly === undefined
        ? RULE_SUGGEST_ONLY_NOT_STORED
        : payload.suggestOnly === true
          ? RULE_SUGGEST_ONLY_NOT_KEPT
          : RULE_SUGGEST_ONLY_CHANGED;
    return { description, variant: 'warning' };
  }
  return descriptionNotStored(payload, saved)
    ? { description: RULE_DESCRIPTION_NOT_STORED, variant: 'warning' }
    : { description: 'Keyword rule saved', variant: 'success' };
};
export const RULE_SUGGEST_ONLY_NOT_STORED =
  'Keyword rule saved, but this server does not know "only suggest" yet: the rule SENDS its reply. Switch the rule off if it must not send.';
export const RULE_SUGGEST_ONLY_NOT_KEPT =
  'Keyword rule saved, but "only suggest" was not kept: the rule SENDS its reply. Switch the rule off if it must not send.';
export const RULE_SUGGEST_ONLY_CHANGED =
  'Keyword rule saved, but "only suggest" was switched off for it while this form was open: the rule SENDS its reply. Open the rule and switch "only suggest" on again if it must not send.';
export const RULE_DESCRIPTION_NOT_STORED =
  'Keyword rule saved, but this server does not store rule descriptions yet: the rule matches its keywords only.';

export const HOLDING_REPLY_LABEL = 'Holding reply (the team still answers)';
export const HOLDING_REPLY_HELP_ON =
  'On: the reply tells the customer the team will answer, so it is sent whenever they write about this topic, also about their own order.';
export const HOLDING_REPLY_HELP_OFF =
  'Off: the reply is sent only when it fully answers what the customer asks.';

/**
 * The `holdingReply` part of a save (FE/BE skew: this bundle can reach a backend without the field).
 * A new rule sends it only when on; an edit only when the admin changed it. A rule that leaves it
 * off is then the same request an older backend always got.
 */
export const holdingReplyPayload = (
  holdingReply: boolean,
  /** The rule's stored value; undefined for a new rule. */
  saved: boolean | undefined
): { holdingReply?: boolean } =>
  (saved === undefined ? holdingReply : holdingReply !== saved) ? { holdingReply } : {};

/** The "After the reply" choices; the helper text says what the customer and the team see. */
export const AFTER_REPLY_OPTIONS: { value: AfterReply; label: string; help: string }[] = [
  {
    value: 'resolve',
    label: 'Resolve the thread',
    help: 'The reply is sent and the thread is resolved.',
  },
  {
    value: 'pending',
    label: 'Wait for the customer',
    help: 'The reply is sent and the thread waits for the customer; it returns to the team when they write back.',
  },
  {
    value: 'keep_open',
    label: 'Keep with the team',
    help: 'The reply is sent and the thread stays open in Needs us, so a teammate still answers it.',
  },
];

/** The customer's name in a reply ("customer" when unknown; `{{customer_name|there}}` sets your own). */
export const CUSTOMER_NAME_PLACEHOLDER = '{{customer_name}}';
export const FIRST_NAME_PLACEHOLDER = '{first_name}';

/**
 * A name placeholder the backend fills: `{{customer_name}}`, `{customer_name}`, `{{first_name}}` or
 * `{first_name}`, with or without a fallback (`{{customer_name|there}}`).
 */
const NAME_PLACEHOLDER = /\{(?:customer_name|first_name)[|}]/;

/**
 * A space between words on one line: space, tab, and the no-break and other Unicode spaces that
 * text pasted from mail clients and word processors carries (U+00A0, U+1680, U+2000–U+200A,
 * U+202F, U+205F, U+3000). Matching only: the admin's own characters stay in the result.
 */
const SPACE = '[ \\t\\u00A0\\u1680\\u2000-\\u200A\\u202F\\u205F\\u3000]';

/**
 * The greeting word the reply opens with, as a whole word ("Hi" in "Hi there", not in "Hi-five").
 */
const OPENING_GREETING = new RegExp(
  `^(?:dear|hi|hello|hey|greetings|good${SPACE}+(?:morning|afternoon|evening))(?![\\p{L}\\p{N}_'’-])`,
  'iu'
);

/**
 * A generic addressee right after the greeting word ("customer", "there", "Sir or Madam"), as whole
 * words and ending the phrase: followed (spaces allowed) by , ! . : ; or the line end. Only these
 * words are ever replaced; "there and thanks…" is not one (the phrase goes on).
 */
const GENERIC_ADDRESSEE = new RegExp(
  `^(${SPACE}+)(?:(?:dear|valued)${SPACE}+)?(?:customers?|clients?|there|friends?|all|everyone|team|sir${SPACE}+or${SPACE}+madam|sir\\/madam|sir|madam|colleagues?|users?)(?=${SPACE}*(?:[,!.:;]|\\r?\\n|$))`,
  'iu'
);

/**
 * A capitalised word right after the greeting word: a name or title the admin wrote ("Mr. Smith").
 * Not after a comma: there it mostly starts a sentence ("Hello, Thank you for…", "Hi, Welcome!"),
 * so "Hello, John" gets the placeholder before the comma ("Hello {{customer_name}}, John").
 */
const NAMED_ADDRESSEE = new RegExp(`^${SPACE}*\\p{Lu}`, 'u');

/**
 * The text with the customer's name in the opening greeting. It never deletes or moves the admin's
 * words, except a generic addressee, which it replaces:
 * - a generic addressee is replaced ("Dear customer," → "Dear {{customer_name}},", "Hi there!" →
 *   "Hi {{customer_name}}!");
 * - a greeting followed by a capitalised word ("Dear Mr. Smith,", "Hi John and welcome") already
 *   names someone: the placeholder can go neither in its place (that deletes the name) nor next to
 *   it ("Dear {{customer_name}} Mr. Smith"), so a "Dear {{customer_name}}," line goes on top and the
 *   admin's greeting stays as written, for them to remove;
 * - any other greeting gets the placeholder right after the greeting word, the rest verbatim
 *   ("Hello," → "Hello {{customer_name}},", "Hello and thank you" → "Hello {{customer_name}} and
 *   thank you");
 * - no greeting: a "Dear {{customer_name}}," line goes on top.
 * A line put on top goes before the whole text, which follows unchanged, leading spaces and blank
 * lines included (they may be the admin's layout; dropping them would delete their characters).
 * Only the first non-blank line is looked at; one that already holds a name placeholder is left as
 * it is. Words may be separated by no-break and other Unicode spaces (see SPACE); the replaced
 * addressee keeps the admin's space in front of it.
 */
export const insertNamePlaceholder = (text: string): string => {
  const body = text.trimStart();
  const firstLine = body.split('\n', 1)[0] ?? '';
  if (NAME_PLACEHOLDER.test(firstLine)) return text;
  const prependLine = `Dear ${CUSTOMER_NAME_PLACEHOLDER},\n\n${text}`;
  const greeting = OPENING_GREETING.exec(body)?.[0];
  if (greeting === undefined) return prependLine;
  const lead = text.slice(0, text.length - body.length);
  const after = body.slice(greeting.length);
  const generic = GENERIC_ADDRESSEE.exec(after);
  if (generic !== null) {
    const [phrase, space = ' '] = generic;
    return `${lead}${greeting}${space}${CUSTOMER_NAME_PLACEHOLDER}${after.slice(phrase.length)}`;
  }
  if (NAMED_ADDRESSEE.test(after)) return prependLine;
  return `${lead}${greeting} ${CUSTOMER_NAME_PLACEHOLDER}${after}`;
};

/** The text already names the customer: any name placeholder the backend fills (see above). */
export const hasNamePlaceholder = (text: string): boolean => NAME_PLACEHOLDER.test(text);

/** Where a template rule puts the knowledge base answer (the backend's placeholder). */
export const KB_ANSWER_PLACEHOLDER = '{{kb_answer}}';

/** The template with the placeholder added on its own paragraph at the end. */
export const insertKbPlaceholder = (text: string): string =>
  text.trim() ? `${text.trimEnd()}\n\n${KB_ANSWER_PLACEHOLDER}` : KB_ANSWER_PLACEHOLDER;

/**
 * Keywords from the input added to the list: split on commas and line breaks (a pasted list adds
 * them all), trimmed, inner spaces collapsed, case-insensitive duplicates dropped.
 */
export const addKeywords = (existing: readonly string[], typed: string): string[] => {
  const seen = new Set(existing.map((kw) => kw.toLocaleLowerCase()));
  const next = [...existing];
  for (const part of typed.split(/[,\n]/)) {
    const keyword = part.replace(/\s+/g, ' ').trim();
    if (!keyword) continue;
    const key = keyword.toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    next.push(keyword);
  }
  return next;
};

/** The keywords the rule would be saved with: the list plus anything still in the input. */
export const draftKeywords = (draft: RuleDraft): string[] =>
  addKeywords(draft.keywords, draft.keywordInput);

export const validateDraft = (
  draft: RuleDraft,
  /** The backend has "Add the customer's order details" (lookupOrderSupported). */
  orderLookupSupported = false,
  /** The list's `orderLookupAvailable` flag (undefined = not said). */
  orderLookupAvailable?: boolean
): RuleDraftErrors => {
  const errors: RuleDraftErrors = {};
  const keywords = draftKeywords(draft);
  if (keywords.length === 0) errors.keywords = 'Add at least one keyword.';
  else if (keywords.length > KEYWORDS_PER_RULE_MAX)
    errors.keywords = `A rule can have at most ${KEYWORDS_PER_RULE_MAX} keywords.`;
  else if (keywords.some((kw) => kw.length > KEYWORD_MAX_LENGTH))
    errors.keywords = `A keyword can be at most ${KEYWORD_MAX_LENGTH} characters.`;
  else if (keywords.some((kw) => tooShort(kw)))
    errors.keywords = `A keyword needs at least ${KEYWORD_MIN_LENGTH} characters: ${keywords
      .filter((kw) => tooShort(kw))
      .map((kw) => `"${kw}"`)
      .join(', ')}.`;
  if (!draft.replyText.trim()) errors.replyText = 'Write the reply text.';
  // Filled only by a knowledge-base rule; in a plain rule the customer would read it word for word
  // (the backend refuses it too, 400 on replyText).
  else if (!draft.useKnowledgeBase && /\{\{\s*kb_answer\s*\}\}/i.test(draft.replyText))
    errors.replyText = `${KB_ANSWER_PLACEHOLDER} is filled only when "Add an answer from the knowledge base" is on. Turn it on, or remove ${KB_ANSWER_PLACEHOLDER} from the reply.`;
  else {
    const orderError = orderLookupError(
      draft.lookupOrder,
      draft.replyText,
      orderLookupSupported,
      orderLookupAvailable
    );
    if (orderError) errors.replyText = orderError;
  }
  if (draft.useKnowledgeBase && kbMatchFraction(draft.kbMatchPercent) === null)
    errors.kbMinSimilarity = KB_MATCH_RANGE_MESSAGE;
  if ((ruleDescriptionValue(draft.description) ?? '').length > RULE_DESCRIPTION_MAX)
    errors.description = RULE_DESCRIPTION_TOO_LONG;
  return errors;
};

export const hasErrors = (errors: RuleDraftErrors): boolean => Object.keys(errors).length > 0;

const FORM_FIELDS = [
  'keywords',
  'replyText',
  'name',
  'kbMinSimilarity',
  'afterReply',
  'holdingReply',
  'description',
  'lookupOrder',
  'suggestOnly',
] as const;

/**
 * Server-side field names → inline messages, for a 400 the form did not catch. When the 400 names
 * exactly ONE field and carries its own message (a keyword another rule already has, say), that
 * message goes under the field; otherwise each field gets its default text.
 */
export const errorsFromFields = (
  fields: readonly string[],
  serverMessage?: string,
  /** The reply text was written: a refusal of it is not "write it" (a placeholder rules cannot fill, say). */
  replyWritten = false
): RuleDraftErrors => {
  const errors: RuleDraftErrors = {};
  const named = FORM_FIELDS.filter((field) => fields.includes(field));
  const message = serverMessage?.trim();
  if (named.length === 1 && fields.length === 1 && message) {
    errors[named[0]] = message;
    return errors;
  }
  if (fields.includes('keywords')) errors.keywords = 'Check the keywords: at least one is needed.';
  if (fields.includes('replyText'))
    errors.replyText = replyWritten
      ? 'The reply text was not accepted. Check its placeholders: only the ones listed under the field can be used.'
      : 'Write the reply text.';
  if (fields.includes('name')) errors.name = 'The name is too long.';
  if (fields.includes('kbMinSimilarity')) errors.kbMinSimilarity = KB_MATCH_RANGE_MESSAGE;
  if (fields.includes('afterReply')) errors.afterReply = 'Choose what happens after the reply.';
  if (fields.includes('holdingReply'))
    errors.holdingReply = 'The holding reply setting was not accepted. Try again later.';
  if (fields.includes('lookupOrder'))
    errors.lookupOrder = 'The order details setting was not accepted. Try again later.';
  if (fields.includes('suggestOnly'))
    errors.suggestOnly = 'What the rule does was not accepted. Try again later.';
  // Among several refused fields the one message is the description's only when it says so.
  if (fields.includes('description'))
    errors.description =
      message && /\bdescription\b/iu.test(message) ? message : RULE_DESCRIPTION_NOT_ACCEPTED;
  return errors;
};
