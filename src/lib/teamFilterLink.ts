/**
 * A link into a Settings rule list that opens it filtered to one team: the team page sends
 * `/settings?team=5#rules/spam`, and the list (`RuleEditor`) starts with that team picked in its
 * own team filter. The filter stays the list's: the admin can widen or clear it there.
 */
const PARAM = 'team';

/** `path` with the team in its query: `/settings#rules/spam` → `/settings?team=5#rules/spam`. */
export const teamFilterPath = (path: string, teamId: number): string => {
  const hashAt = path.indexOf('#');
  const base = hashAt === -1 ? path : path.slice(0, hashAt);
  const hash = hashAt === -1 ? '' : path.slice(hashAt);
  return `${base}${base.includes('?') ? '&' : '?'}${PARAM}=${teamId}${hash}`;
};

/** The team the current address asks a rule list to start with, or null. */
export const teamFilterFromAddress = (): number[] | null => {
  if (typeof window === 'undefined') return null;
  const raw = new URLSearchParams(window.location.search).get(PARAM);
  if (raw === null || !/^[1-9]\d{0,9}$/.test(raw)) return null;
  return [Number(raw)];
};
