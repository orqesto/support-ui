import { describe, expect, it } from 'vitest';
import { fromOptionsOf } from '../composeFromOptions';

const source = { id: 5, name: 'Help', type: 'email', addresses: ['help@example.com'] };
const labels = (over: object) => fromOptionsOf({ ...source, ...over }).map(({ label }) => label);

describe('the From picker names a Microsoft mailbox', () => {
  it.each([
    [{ emailProvider: 'microsoft' }, 'help@example.com (Help, Microsoft 365)'],
    [{ emailProvider: 'microsoft', name: 'help@example.com' }, 'help@example.com (Microsoft 365)'],
    [{ emailProvider: 'microsoft', addresses: [] }, 'Help (Microsoft 365)'],
    [{ emailProvider: null }, 'help@example.com (Help)'],
    [{}, 'help@example.com (Help)'],
    [{ addresses: [] }, 'Help (email)'],
  ])('%j', (over, label) => {
    expect(labels(over)).toEqual([label]);
  });
});
