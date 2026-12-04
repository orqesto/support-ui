/**
 * A popover inside a modal keeps Tab inside its panel, and only for keys pressed in the panel. A
 * key pressed in something drawn elsewhere from the panel's content (a portal: a nested menu or
 * dialog) belongs to that, not to the panel.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createPortal } from 'react-dom';
import { Button } from '@/components/ui/Button';
import { Popover } from '../Popover';

const pageKey = vi.fn();
afterEach(() => {
  document.removeEventListener('keydown', pageKey);
  cleanup();
  vi.clearAllMocks();
});

const Harness = () => (
  <div role="dialog" aria-modal="true" aria-label="Modal">
    <Popover
      open
      onOpenChange={() => undefined}
      ariaLabel="Panel"
      width={200}
      trigger={() => <Button>Open</Button>}
    >
      <Button>First</Button>
      <Button>Last</Button>
      {createPortal(<Button>Elsewhere</Button>, document.body)}
    </Popover>
  </div>
);
const tab = (target: Element, shiftKey = false) =>
  act(() => {
    fireEvent.keyDown(target, { key: 'Tab', shiftKey });
  });

describe('Popover in a modal: Tab', () => {
  it('goes round inside the panel', () => {
    render(<Harness />);
    const last = screen.getByRole('button', { name: 'Last' });
    last.focus();
    tab(last);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'First' }));
  });

  it('pressed outside the panel, though in its content: left alone', () => {
    document.addEventListener('keydown', pageKey);
    render(<Harness />);
    const elsewhere = screen.getByRole('button', { name: 'Elsewhere' });
    elsewhere.focus();
    tab(elsewhere, true);
    expect(document.activeElement).toBe(elsewhere);
    expect(pageKey).toHaveBeenCalledTimes(1);
    expect((pageKey.mock.calls[0][0] as KeyboardEvent).defaultPrevented).toBe(false);
  });

  it('CONTROL: pressed in the panel, the page does not see it', () => {
    document.addEventListener('keydown', pageKey);
    render(<Harness />);
    const first = screen.getByRole('button', { name: 'First' });
    first.focus();
    tab(first);
    expect(pageKey).not.toHaveBeenCalled();
  });
});
