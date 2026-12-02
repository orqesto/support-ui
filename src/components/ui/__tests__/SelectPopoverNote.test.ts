/**
 * A picker row's note ("Only for Sales") must reach a screen reader as focus moves. On Apple
 * devices react-select's live region is the only thing read (no aria-activedescendant), and its
 * default says only "Lead disabled, 3 of 5." — never why.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Select } from '../Select';
import { announceFocusWithNote } from '../Select/SelectPopover';
import type { Option } from '../Select';

const options: Option[] = [
  { value: '1', label: 'VIP' },
  { value: '2', label: 'Refund' },
  { value: '3', label: 'Lead', isDisabled: true, note: 'Only for Sales' },
];
const focus = (focused: Option, over: Partial<Parameters<typeof announceFocusWithNote>[0]> = {}) =>
  announceFocusWithNote({
    context: 'menu',
    focused,
    options,
    label: focused.label,
    selectValue: [],
    isDisabled: !!focused.isDisabled,
    isSelected: false,
    isAppleDevice: true,
    ...over,
  });

describe('announceFocusWithNote', () => {
  it('reads the note with the disabled row', () => {
    expect(focus(options[2])).toBe('Lead disabled, Only for Sales, 3 of 3.');
  });

  it("CONTROL: a row without a note reads exactly react-select's own wording", () => {
    expect(focus(options[1])).toBe('Refund, 2 of 3.');
    expect(focus(options[1], { isSelected: true })).toBe('Refund selected, 2 of 3.');
  });

  it('off Apple devices it says nothing for the menu, as react-select does (the row itself is read)', () => {
    expect(focus(options[2], { isAppleDevice: false })).toBe('');
  });
});

describe('a greyed row in the popover', () => {
  afterEach(cleanup);
  const renderMenu = (rows: Option[]) =>
    render(
      createElement(Select, {
        variant: 'popover',
        multi: true,
        'aria-label': 'Labels',
        open: true,
        onOpenChange: () => {},
        options: rows,
        value: [],
        onChange: () => {},
        trigger: () => null,
      })
    );

  it('with a note: the row is not dimmed as a whole (the note keeps its contrast)', () => {
    renderMenu([{ value: '3', label: 'Lead', isDisabled: true, note: 'Only for Sales' }]);
    expect(screen.getByRole('option', { name: /^Lead/ }).className).not.toContain('opacity-50');
  });

  it('CONTROL: without a note it is dimmed whole, as before', () => {
    renderMenu([{ value: '3', label: 'Lead', isDisabled: true }]);
    expect(screen.getByRole('option', { name: /^Lead/ }).className).toContain('opacity-50');
  });
});

describe('the popover really announces the note (react-select in Apple mode)', () => {
  const platform = Object.getOwnPropertyDescriptor(window.navigator, 'platform');
  afterEach(() => {
    cleanup();
    if (platform) Object.defineProperty(window.navigator, 'platform', platform);
    else Reflect.deleteProperty(window.navigator, 'platform');
  });

  const liveText = () =>
    [...document.querySelectorAll('[aria-live]')].map((el) => el.textContent ?? '').join(' ');

  const focusThirdRow = (rows: Option[]) => {
    // react-select reads the platform when it mounts: a Mac makes the live region the only voice.
    Object.defineProperty(window.navigator, 'platform', { value: 'MacIntel', configurable: true });
    render(
      createElement(Select, {
        variant: 'popover',
        multi: true,
        'aria-label': 'Labels',
        open: true,
        onOpenChange: () => {},
        options: rows,
        value: [],
        onChange: () => {},
        trigger: () => null,
      })
    );
    const input = screen.getByRole('combobox', { name: 'Labels' });
    // Down until the third row ("Lead") has focus — where the menu starts is react-select's call.
    for (let step = 0; step < 4 && !/Lead/.test(liveText()); step += 1) {
      fireEvent.keyDown(input, { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 });
    }
    return liveText();
  };

  it('focus on a greyed row with a note: the live region says the note', () => {
    expect(focusThirdRow(options)).toContain('Lead disabled, Only for Sales, 3 of 3.');
  });

  it("CONTROL: rows without notes keep react-select's own wording", () => {
    const plain = options.map(({ note: _note, ...row }) => row);
    const text = focusThirdRow(plain);
    expect(text).toContain('Lead disabled, 3 of 3.');
    expect(text).not.toContain('Only for');
  });
});
