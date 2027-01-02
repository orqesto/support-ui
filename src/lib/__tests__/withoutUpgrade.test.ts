import { afterEach, describe, expect, it } from 'vitest';
import { withoutUpgrade } from '../withoutUpgrade';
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
  // A dot inside a web address or a number ends no sentence.
  [
    'Limit reached (3/3). Upgrade at https://app.example.com/billing to add more.',
    'Limit reached (3/3).',
  ],
  ['Free includes 1 user. Upgrade at app.example/pricing.', 'Free includes 1 user.'],
  [
    'Used 1.5 of 1.5 GB. Upgrade to add more. Old files stay.',
    'Used 1.5 of 1.5 GB. Old files stay.',
  ],
  ['Limit reached. Upgrade at app.example/billing.Pause one to go on.', 'Limit reached.'],
  // What the offer is of goes with it.
  ['Pause one, or upgrade to Pro to add more', 'Pause one to add more'],
  ['Pause one or upgrade to the Pro plan to add more.', 'Pause one to add more.'],
  ['Pause one, or upgrade to Pro.', 'Pause one.'],
  ['Pause one or upgrade at app.example/billing to add more.', 'Pause one to add more.'],
  ['Pause one or upgrade to Pro or Team to add more.', 'Pause one to add more.'],
  [
    'No AI provider is set. Connect your own AI provider in Settings, or upgrade to a managed plan to use our AI.',
    'No AI provider is set. Connect your own AI provider in Settings to use our AI.',
  ],
  [
    'Limit reached (3/3). Pause another channel or upgrade your plan.',
    'Limit reached (3/3). Pause another channel.',
  ],
  ['Limit reached (3/3). Please upgrade your plan.', 'Limit reached (3/3).'],
];
/** No offer, or nothing that could stand without it: the words stay as they are. */
const KEPT = [
  'The buyer asked for a refund. Reply to the buyer.',
  'A refund was asked for. Reply to the buyer.',
  'The message was rejected. The upgraded mail server did it.',
  'Upgraded mail server rejected the message. Try again.',
  'A buyout is planned. The upgrades are done. Try again.',
  'Contact the buyer at shop.example or the upgrader.',
  'Upgrade your plan.',
  'Please upgrade. Your teams keep working.',
  'This feature requires a plan upgrade. It is not in your plan.',
  '',
];
afterEach(() => useHipaaModeStore.setState({ hipaaMode: false, settled: false }));

describe('offers to pay', () => {
  it.each(SENTENCES)('on: "%s"', (text, expected) => {
    useHipaaModeStore.setState({ hipaaMode: true, settled: true });
    expect(withoutUpgrade(text)).toBe(expected);
  });
  it.each(KEPT)('on and off: "%s" stays', (text) => {
    expect(withoutUpgrade(text)).toBe(text);
    useHipaaModeStore.setState({ hipaaMode: true, settled: true });
    expect(withoutUpgrade(text)).toBe(text);
  });
  it.each(SENTENCES)('off: "%s" is unchanged', (text) => {
    expect(withoutUpgrade(text)).toBe(text);
  });
});
