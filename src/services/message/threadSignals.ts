import type { DraftWithdrawnReason, NextStep, SignalMadeBy } from '@/types';

/*
 * The thread signals (backend 2026-12-22), read ONCE here so no surface sees a malformed value.
 * A value outside its set is dropped (read as an older backend: no chip), never kept as a
 * signal: a truthy junk `draftWithdrawn` would hide a live draft. A valid null is kept. A key the
 * backend did not send stays absent, so "older backend" still reads as absent.
 */

const NEXT_STEPS: readonly NextStep[] = ['review', 'suggestion', 'customer_waits'];
const WARNINGS: readonly string[] = ['spam', 'suspicious'];
const MADE_BY: readonly SignalMadeBy[] = ['ai', 'keyword_rule'];
const WITHDRAWN_REASONS: readonly DraftWithdrawnReason[] = [
  'rule_off',
  'rule_deleted',
  'drafts_off',
  'answered',
  'newer_email',
];

const oneOf =
  (allowed: readonly string[]) =>
  (value: unknown): boolean =>
    value === null || (typeof value === 'string' && allowed.includes(value));

const isWithdrawn = (value: unknown): boolean => {
  if (value === null) return true;
  if (!value || typeof value !== 'object') return false;
  const { reason, at } = value as { reason?: unknown; at?: unknown };
  return (
    typeof reason === 'string' &&
    (WITHDRAWN_REASONS as readonly string[]).includes(reason) &&
    typeof at === 'string'
  );
};

const VALID: Record<string, (value: unknown) => boolean> = {
  nextStep: oneOf(NEXT_STEPS),
  warning: oneOf(WARNINGS),
  autoHandledAt: (value) => value === null || typeof value === 'string',
  autoReplyMadeBy: oneOf(MADE_BY),
  draftMadeBy: oneOf(MADE_BY),
  draftWithdrawn: isWithdrawn,
  contradiction: (value) => typeof value === 'boolean',
  lead: (value) => typeof value === 'boolean',
};

/** The message with every malformed signal dropped; anything else (null included) as sent. */
export const normalizeThreadSignals = <T>(message: T): T => {
  if (!message || typeof message !== 'object') return message;
  const source = message as Record<string, unknown>;
  const bad = Object.keys(VALID).filter((key) => key in source && !VALID[key](source[key]));
  if (bad.length === 0) return message;
  const kept = { ...source };
  for (const key of bad) delete kept[key];
  return kept as T;
};
