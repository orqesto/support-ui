import { afterEach, describe, expect, it } from 'vitest';
import { withoutUpgrade } from '../withoutUpgrade';
import { dropUpgrade } from '../withoutUpgradeRules';
import { useHipaaModeStore } from '@/stores/hipaaModeStore';

const SENTENCES: [string, string][] = [
  ['Your plan includes one team. Upgrade to use teams.', 'Your plan includes one team.'],
  ['Free includes 1 — upgrade to add more.', 'Free includes 1.'],
  ['Your existing teams keep working; upgrade to add more.', 'Your existing teams keep working.'],
  [
    'They keep working; pause one or upgrade to add more.',
    'They keep working; pause one to add more.',
  ],
  [
    "You've reached your plan's user limit. Upgrade your plan to add more seats.",
    "You've reached your plan's user limit.",
  ],
  ['Add your own AI key or upgrade.', 'Add your own AI key.'],
  [
    'Not in your plan. Upgrade, or connect your own AI key.',
    'Not in your plan. Connect your own AI key.',
  ],
  [
    'Ask an admin to upgrade or connect your own AI key.',
    'Ask an admin to connect your own AI key.',
  ],
  ['Free some room or upgrade your plan, then copy again.', 'Free some room, then copy again.'],
  ['It is used up. Ask an admin to buy more messages or upgrade.', 'It is used up.'],
  ['It is used up. Buying more messages or upgrading adds to it.', 'It is used up.'],
];
afterEach(() =>
  useHipaaModeStore.setState({ hipaaMode: false, settled: false, dropUpgrade: undefined })
);

describe('offers to pay', () => {
  it.each(SENTENCES)('on: "%s"', (text, expected) => {
    useHipaaModeStore.setState({ hipaaMode: true, settled: true, dropUpgrade });
    expect(withoutUpgrade(text)).toBe(expected);
  });
  it.each(SENTENCES)('off: "%s" is unchanged', (text) => {
    expect(withoutUpgrade(text)).toBe(text);
  });
});
