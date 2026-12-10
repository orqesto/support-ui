import { describe, it, expect } from 'vitest';
import { undoBlockedText } from '../kbAnswerUndo';
import type { KbUndoBlock, KbUndoNotChecked } from '@/features/kb/services/kbEngine.types';

/**
 * Round 24: an undo refused for personal data. The server's words win when it sends them; the
 * fallback says the same as the backend's `undoBlockedMessage` (UNDO_*_BLOCK) word for word.
 */
const UNCHECKED = 'the text it would put back could not be checked for personal data';
const personal = (over: Partial<KbUndoBlock> = {}): KbUndoBlock => ({
  entryId: 7,
  publicId: 'KB-7',
  reason: 'personal_data',
  ...over,
});
const unreadable = (notChecked?: KbUndoNotChecked): KbUndoBlock =>
  personal({ unreadable: true, ...(notChecked ? { notChecked } : {}) });

describe('undoBlockedText — personal data', () => {
  it('personal data found: says so and names the entry, never "cannot be put back"', () => {
    expect(undoBlockedText([personal()])).toBe(
      'Nothing was undone: the text it would put back contains personal data about an identifiable person. Entry: #KB-7.'
    );
  });

  it.each([
    ['unreadable', `${UNCHECKED}.`],
    ['unchecked', `${UNCHECKED}: the AI check did not answer. Try again later.`],
    [
      'unreadableAnswer',
      `${UNCHECKED}: the AI's answer about it could not be read. Try again later.`,
    ],
    [
      'waitingForAi',
      `${UNCHECKED}: no AI is set up in this workspace. It is checked once AI is set up.`,
    ],
  ] as const)('could not be checked (%s): its own cause and advice', (notChecked, why) => {
    expect(undoBlockedText([unreadable(notChecked)])).toBe(
      `Nothing was undone: ${why} Entry: #KB-7.`
    );
  });

  it('an older backend with no notChecked reads plain "could not be checked"', () => {
    expect(undoBlockedText([unreadable()])).toBe(`Nothing was undone: ${UNCHECKED}. Entry: #KB-7.`);
  });

  it('the AI causes come first, as the backend orders them', () => {
    expect(
      undoBlockedText([
        unreadable('unreadable'),
        { ...unreadable('waitingForAi'), entryId: 8, publicId: 'KB-8' },
        { ...unreadable('unchecked'), entryId: 9, publicId: null },
      ])
    ).toBe(
      `Nothing was undone: ${UNCHECKED}: the AI check did not answer. Try again later. Entries: #KB-7, #KB-8, #9.`
    );
  });

  it('one block with real personal data outweighs a could-not-check one', () => {
    expect(
      undoBlockedText([unreadable('unchecked'), { ...personal(), entryId: 8, publicId: 'KB-8' }])
    ).toMatch(/^Nothing was undone: the text it would put back contains personal data about/);
  });

  it('a mixed list says both reasons', () => {
    expect(
      undoBlockedText([{ entryId: 12, publicId: 'KB-12', reason: 'changed_after' }, personal()])
    ).toBe(
      'Nothing was undone: some entries changed after this answer, and the text it would put back contains personal data about an identifiable person. Entries: #KB-12, #KB-7.'
    );
  });

  it("the server's own words are shown when sent (FE and BE never drift)", () => {
    expect(undoBlockedText([personal()], '  The server says why.  ')).toBe(
      'The server says why. Entry: #KB-7.'
    );
    // Blank words are none.
    expect(undoBlockedText([personal()], ' ')).toMatch(/contains personal data/);
  });

  it('CONTROL: a list without personal data keeps the per-entry words, server words unused', () => {
    expect(
      undoBlockedText(
        [{ entryId: 12, publicId: 'KB-12', reason: 'changed_after' }],
        'Some entries changed after this answer; nothing was undone.'
      )
    ).toBe('Nothing was undone. #KB-12 was changed by someone after your answer.');
  });
});
