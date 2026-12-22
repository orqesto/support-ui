/**
 * The platform setting `searchRequestDeadline` (backend platform_settings): a time limit for one
 * thread search request. At the limit the backend skips the count, scope and snippets and still
 * returns the page, marked `search.deadline`. Absent from an older backend's settings.
 */
export type SearchDeadlineSettings = {
  enabled: boolean;
  budgetMs: number;
  pageFloorMs: number;
};

/** PUT /settings/search-deadline — a partial of the same shape. */
export type PlatformSearchDeadlineInput = Partial<SearchDeadlineSettings>;

/** The bounds the backend's write schema checks (whole milliseconds). */
export const SEARCH_DEADLINE_BOUNDS = {
  budgetMs: { min: 500, max: 10000 },
  pageFloorMs: { min: 100, max: 5000 },
} as const;

export const SEARCH_DEADLINE_DEFAULTS: SearchDeadlineSettings = {
  enabled: false,
  budgetMs: 3000,
  pageFloorMs: 1000,
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** A plain value, or a `{ value }` field as other sections send them. */
const unwrap = (raw: unknown): unknown => (isRecord(raw) && 'value' in raw ? raw.value : raw);

const wholeIn = (raw: unknown, bounds: { min: number; max: number }, fallback: number): number => {
  const value = unwrap(raw);
  return typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= bounds.min &&
    value <= bounds.max
    ? value
    : fallback;
};

/** undefined when the backend does not send the key (it predates it); defaults per bad field. */
export const normalizeSearchDeadline = (raw: unknown): SearchDeadlineSettings | undefined => {
  if (!isRecord(raw)) return undefined;
  const enabled = unwrap(raw.enabled);
  return {
    enabled: typeof enabled === 'boolean' ? enabled : SEARCH_DEADLINE_DEFAULTS.enabled,
    budgetMs: wholeIn(
      raw.budgetMs,
      SEARCH_DEADLINE_BOUNDS.budgetMs,
      SEARCH_DEADLINE_DEFAULTS.budgetMs
    ),
    pageFloorMs: wholeIn(
      raw.pageFloorMs,
      SEARCH_DEADLINE_BOUNDS.pageFloorMs,
      SEARCH_DEADLINE_DEFAULTS.pageFloorMs
    ),
  };
};
