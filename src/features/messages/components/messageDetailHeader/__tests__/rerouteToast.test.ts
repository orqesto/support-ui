import { describe, expect, it } from 'vitest';
import { rerouteToast } from '../rerouteToast';

const base = { from: null, to: null, method: 'ai' as const };

describe('rerouteToast', () => {
  it('moved: success, says the team changed and how', () => {
    expect(rerouteToast({ ...base, outcome: 'moved' })).toEqual({
      tone: 'success',
      text: 'Reanalysed. Team and category re-decided by AI: moved to another team.',
    });
  });
  it('categorised, unchanged', () => {
    expect(rerouteToast({ ...base, outcome: 'categorised', method: 'router' })?.text).toMatch(
      /by similarity.*category changed/
    );
    expect(rerouteToast({ ...base, outcome: 'unchanged', method: 'keep' })?.text).toMatch(
      /Team and category stay as they were/
    );
  });
  it('not permitted, filtered, failed, not routable are warnings with words', () => {
    expect(rerouteToast({ ...base, outcome: 'not_permitted', method: null })?.text).toMatch(
      /needs permission to manage messages/
    );
    expect(rerouteToast({ ...base, outcome: 'failed', method: null })?.tone).toBe('warning');
    expect(rerouteToast({ ...base, outcome: 'filtered', method: null })?.tone).toBe('warning');
    expect(rerouteToast({ ...base, outcome: 'not_routable', method: null })?.tone).toBe('warning');
  });
  it('is silent on an older backend; stale and an unknown outcome stay generic', () => {
    expect(rerouteToast(undefined)).toBeNull();
    expect(rerouteToast({ ...base, outcome: 'stale' })?.text).toMatch(/changed meanwhile/);
    expect(rerouteToast({ ...base, outcome: 'future' as never })?.tone).toBe('success');
  });
});
