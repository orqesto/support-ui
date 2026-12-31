import type { ChatAnswerSource } from '@/features/settings/services/chatWidget.service';

/** The most sources one line names; the rest are counted. */
const SHOWN_SOURCES = 3;

const sourceName = (source: ChatAnswerSource['sources'][number]): string => {
  if (source.title === null) return source.removed ? 'a removed page' : 'a page you cannot open';
  return source.teams.length > 0 ? `${source.title} (${source.teams.join(', ')})` : source.title;
};

/**
 * Where a bot line of a widget chat came from, as one line under it; null = nothing to say (a
 * visitor's line, an answer whose row names no source, or a backend that does not send it).
 */
export const answerSourceLine = (source: ChatAnswerSource | null | undefined): string | null => {
  if (!source) return null;
  if (source.kind === 'about_us') return 'From: About us';
  if (source.kind === 'rule') return 'From: a response rule';
  if (source.kind === 'fixed') return 'Fixed text';
  if (source.kind !== 'knowledge' || !Array.isArray(source.sources) || source.sources.length === 0)
    return null;
  const more = source.sources.length - SHOWN_SOURCES;
  const named = source.sources.slice(0, SHOWN_SOURCES).map(sourceName).join(', ');
  const label = source.sourcesUsed === false ? 'Given to the AI' : 'From';
  return `${label}: ${named}${more > 0 ? ` and ${more} more` : ''}`;
};
