/** The one line under a bot's chat line that says where it came from. Invented data. */
import { describe, expect, it } from 'vitest';
import { answerSourceLine } from '../chatAnswerSourceLine';

const page = (title: string | null, teams: string[] = [], removed = false) => ({
  kind: 'documentation' as const,
  title,
  teams,
  removed,
});

describe('answerSourceLine', () => {
  it('names the three kinds that have no sources', () => {
    expect(answerSourceLine({ kind: 'about_us', sources: [] })).toBe('From: About us');
    expect(answerSourceLine({ kind: 'rule', sources: [] })).toBe('From: a response rule');
    expect(answerSourceLine({ kind: 'fixed', sources: [] })).toBe('Fixed text');
  });

  it('names a source with its teams, and without brackets when it is for the whole workspace', () => {
    expect(
      answerSourceLine({
        kind: 'knowledge',
        sources: [page('Returns policy'), page('Price list', ['Sales', 'Billing'])],
      })
    ).toBe('From: Returns policy, Price list (Sales, Billing)');
  });

  it('a source the reader may not open, and one that no longer exists, are said without a title', () => {
    expect(
      answerSourceLine({
        kind: 'knowledge',
        sources: [page(null), page(null, [], true)],
      })
    ).toBe('From: a page you cannot open, a removed page');
  });

  it('says "Given to the AI" only when the backend says the used sources are not known', () => {
    const sources = [page('Returns policy'), page(null)];
    const line = (sourcesUsed?: boolean) =>
      answerSourceLine({
        kind: 'knowledge',
        sources,
        ...(sourcesUsed !== undefined && { sourcesUsed }),
      });
    expect(line(false)).toBe('Given to the AI: Returns policy, a page you cannot open');
    expect(line(true)).toBe('From: Returns policy, a page you cannot open');
    // An older backend does not send the field.
    expect(line()).toBe('From: Returns policy, a page you cannot open');
  });

  it('names at most three sources and counts the rest', () => {
    expect(
      answerSourceLine({
        kind: 'knowledge',
        sources: [page('One'), page('Two'), page('Three'), page('Four'), page('Five')],
      })
    ).toBe('From: One, Two, Three and 2 more');
    // CONTROL: exactly three has no count.
    expect(
      answerSourceLine({ kind: 'knowledge', sources: [page('One'), page('Two'), page('Three')] })
    ).toBe('From: One, Two, Three');
  });

  it('says nothing when there is nothing to say', () => {
    expect(answerSourceLine(undefined)).toBeNull();
    expect(answerSourceLine(null)).toBeNull();
    expect(answerSourceLine({ kind: 'knowledge', sources: [] })).toBeNull();
    // A kind a newer backend might add is not guessed at.
    expect(answerSourceLine({ kind: 'order', sources: [] } as never)).toBeNull();
  });
});
