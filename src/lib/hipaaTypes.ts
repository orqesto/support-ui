/** Channels (and connection types) HIPAA mode switches off. Mail (`email`) stays on. */
const BLOCKED_TYPES: ReadonlySet<string> = new Set([
  'slack',
  'telegram',
  'whatsapp',
  'gmail',
  'jira',
  'confluence',
]);

export const isHipaaBlockedType = (type: string | null | undefined): boolean =>
  typeof type === 'string' && BLOCKED_TYPES.has(type.toLowerCase());
