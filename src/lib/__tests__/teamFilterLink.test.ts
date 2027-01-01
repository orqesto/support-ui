import { afterEach, describe, expect, it } from 'vitest';
import { teamFilterFromAddress, teamFilterPath } from '../teamFilterLink';

const goTo = (address: string) => window.history.replaceState(null, '', address);
afterEach(() => goTo('/'));

describe('teamFilterPath', () => {
  it('puts the team before the hash', () => {
    expect(teamFilterPath('/settings#rules/spam', 5)).toBe('/settings?team=5#rules/spam');
  });
  it('keeps a query the path already has, and works without a hash', () => {
    expect(teamFilterPath('/settings?tab=rules#rules/spam', 5)).toBe(
      '/settings?tab=rules&team=5#rules/spam'
    );
    expect(teamFilterPath('/settings', 5)).toBe('/settings?team=5');
  });
});

describe('teamFilterFromAddress', () => {
  it('reads the team a link put in the address', () => {
    goTo(teamFilterPath('/settings#rules/spam', 5));
    expect(teamFilterFromAddress()).toEqual([5]);
  });
  it.each([
    '/settings#rules/spam',
    '/settings?team=#x',
    '/settings?team=abc',
    '/settings?team=0',
    '/settings?team=-3',
    '/settings?team=5x',
    '/settings?team=99999999999',
  ])('CONTROL: %s asks for no team', (address) => {
    goTo(address);
    expect(teamFilterFromAddress()).toBeNull();
  });
});
