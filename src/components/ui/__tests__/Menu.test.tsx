import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import userEvent from '@testing-library/user-event';
import { Button } from '@/components/ui/Button';
import { Menu, MenuGroup, MenuItem, MenuLabel, MenuSeparator } from '@/components/ui/Menu';

const renderMenu = (onPick = vi.fn()) => {
  render(
    <div>
      <span>outside</span>
      <Menu
        ariaLabel="Row actions"
        trigger={({ open, toggle }) => (
          <Button aria-expanded={open} onClick={toggle}>
            More
          </Button>
        )}
      >
        <MenuLabel>Actions</MenuLabel>
        <MenuItem onSelect={onPick}>Open</MenuItem>
        <MenuSeparator />
        <MenuItem onSelect={vi.fn()} checked>
          Pinned
        </MenuItem>
      </Menu>
    </div>
  );
  return onPick;
};

describe('Menu', () => {
  it('is closed until its trigger is clicked', () => {
    renderMenu();
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    expect(screen.getByRole('menu', { name: 'Row actions' })).toBeInTheDocument();
  });

  it('runs an item and closes', () => {
    const onPick = renderMenu();
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Open' }));
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('closes on Escape and on a click outside', () => {
    renderMenu();
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.mouseDown(screen.getByText('outside'));
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('can be used from the keyboard: focus moves in, arrows move, Escape returns to the trigger', async () => {
    renderMenu();
    const trigger = screen.getByRole('button', { name: 'More' });
    fireEvent.click(trigger);
    await vi.waitFor(() => expect(screen.getByRole('menuitem', { name: 'Open' })).toHaveFocus());
    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Open' }), { key: 'ArrowDown' });
    expect(screen.getByRole('menuitemcheckbox', { name: 'Pinned' })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole('menuitemcheckbox', { name: 'Pinned' }), {
      key: 'ArrowDown',
    });
    expect(screen.getByRole('menuitem', { name: 'Open' })).toHaveFocus();
    fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' });
    expect(trigger).toHaveFocus();
  });

  it('draws the focus ring inside each row: the panel scrolls, and its edge clips a ring outside', () => {
    renderMenu();
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    const rows = screen.getByRole('menu').querySelectorAll('[role^="menuitem"]');
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row).toHaveClass('focus-visible:ring-inset', 'focus-visible:ring-offset-0');
      expect(row).not.toHaveClass('focus-visible:ring-offset-2');
    }
  });

  it('a hint without wrap stays at the right edge, beside the label', () => {
    render(
      <Menu ariaLabel="Views" trigger={({ toggle }) => <Button onClick={toggle}>Views</Button>}>
        <MenuItem onSelect={vi.fn()} hint="12">
          Open
        </MenuItem>
      </Menu>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Views' }));
    const hint = within(screen.getByRole('menuitem', { name: 'Open' })).getByText('12');
    expect(hint).toHaveClass('ml-auto');
    expect(hint.parentElement).not.toHaveClass('flex-col');
  });

  it('marks a checked item for assistive tech', () => {
    renderMenu();
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    expect(screen.getByRole('menuitemcheckbox', { name: 'Pinned' })).toHaveAttribute(
      'aria-checked',
      'true'
    );
  });
});

const renderGroupMenu = ({ defaultOpen = false, count = 0 } = {}) => {
  const onPick = vi.fn();
  render(
    <Menu
      ariaLabel="Fruit menu"
      trigger={({ open, toggle }) => (
        <Button aria-expanded={open} onClick={toggle}>
          Fruit
        </Button>
      )}
    >
      <MenuItem onSelect={vi.fn()}>First</MenuItem>
      <MenuGroup label="Citrus" defaultOpen={defaultOpen} count={count}>
        <MenuItem onSelect={onPick} checked={false} keepOpen>
          Lemon
        </MenuItem>
        <MenuItem onSelect={vi.fn()} checked keepOpen>
          Lime
        </MenuItem>
      </MenuGroup>
      <MenuItem onSelect={vi.fn()}>Last</MenuItem>
    </Menu>
  );
  fireEvent.click(screen.getByRole('button', { name: 'Fruit' }));
  return { onPick, menu: screen.getByRole('menu', { name: 'Fruit menu' }) };
};

describe('MenuGroup', () => {
  it('opens and closes its items in place; the menu stays open and nothing runs', () => {
    const { menu, onPick } = renderGroupMenu();
    const row = within(menu).getByRole('menuitem', { name: 'Citrus' });
    expect(row).toHaveAttribute('aria-expanded', 'false');
    // Its focus ring sits inside the row too, out of reach of the panel's clipping edge.
    expect(row).toHaveClass('focus-visible:ring-inset', 'focus-visible:ring-offset-0');
    // Closed, it controls nothing on the page: no id that points nowhere.
    expect(row).not.toHaveAttribute('aria-controls');
    expect(within(menu).queryByRole('menuitemcheckbox', { name: 'Lemon' })).toBeNull();
    fireEvent.click(row);
    expect(row).toHaveAttribute('aria-expanded', 'true');
    const items = within(menu).getByRole('group', { name: 'Citrus' });
    expect(row).toHaveAttribute('aria-controls', items.id);
    expect(within(items).getAllByRole('menuitemcheckbox')).toHaveLength(2);
    expect(onPick).not.toHaveBeenCalled();
    fireEvent.click(row);
    expect(row).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('menu', { name: 'Fruit menu' })).toBeInTheDocument();
  });

  it('starts open when told; the count is in the name only while closed', () => {
    const { menu } = renderGroupMenu({ defaultOpen: true, count: 1 });
    expect(within(menu).getByRole('menuitem', { name: 'Citrus' })).toHaveAttribute(
      'aria-expanded',
      'true'
    );
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Citrus' }));
    expect(within(menu).getByRole('menuitem', { name: 'Citrus, 1 selected' })).toBeInTheDocument();
  });

  it('works from the keyboard: arrows reach the row and the items inside; Enter and Space toggle', async () => {
    const user = userEvent.setup();
    const { menu } = renderGroupMenu();
    await vi.waitFor(() =>
      expect(within(menu).getByRole('menuitem', { name: 'First' })).toHaveFocus()
    );
    await user.keyboard('{ArrowDown}');
    const row = within(menu).getByRole('menuitem', { name: 'Citrus' });
    expect(row).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(row).toHaveAttribute('aria-expanded', 'true');
    await user.keyboard('{ArrowDown}');
    expect(within(menu).getByRole('menuitemcheckbox', { name: 'Lemon' })).toHaveFocus();
    await user.keyboard('{ArrowUp}');
    await user.keyboard(' ');
    expect(row).toHaveAttribute('aria-expanded', 'false');
    await user.keyboard('{ArrowDown}');
    expect(within(menu).getByRole('menuitem', { name: 'Last' })).toHaveFocus();
  });
});

describe('MenuItem hint', () => {
  it('is the item’s description, apart from its name', () => {
    render(
      <Menu
        ariaLabel="Hinted"
        trigger={({ toggle }) => <Button onClick={toggle}>Open hinted</Button>}
      >
        <MenuItem onSelect={vi.fn()} hint="no named reason">
          Needs review
        </MenuItem>
      </Menu>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Open hinted' }));
    expect(
      screen.getByRole('menuitem', { name: 'Needs review', description: 'no named reason' })
    ).toBeInTheDocument();
  });
});

/**
 * The panel's height: jsdom has no layout, so the trigger's box and the panel's content height are
 * stubbed; what a real screen shows (the scroll bar, the flip) is for a browser to confirm.
 */
describe('Menu panel height', () => {
  let contentHeight = 0;
  let observed: (() => void) | null = null;
  let watched: Element[] = [];
  let disconnects = 0;
  const realInnerHeight = window.innerHeight;
  const viewport = (height: number) =>
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: height });
  const realObserver = globalThis.ResizeObserver;

  const place = (rect: { top: number; bottom: number }, height: number) => {
    contentHeight = height;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      top: rect.top,
      bottom: rect.bottom,
      left: 10,
      right: 60,
      width: 50,
      height: rect.bottom - rect.top,
      x: 10,
      y: rect.top,
      toJSON: () => ({}),
    } as DOMRect);
    Object.defineProperty(HTMLElement.prototype, 'scrollHeight', {
      configurable: true,
      get() {
        return (this as HTMLElement).getAttribute('role') === 'menu' ? contentHeight : 0;
      },
    });
    globalThis.ResizeObserver = class {
      constructor(callback: () => void) {
        observed = callback;
      }
      observe(target: Element) {
        watched.push(target);
      }
      unobserve() {}
      disconnect() {
        disconnects += 1;
      }
    } as unknown as typeof ResizeObserver;
    renderMenu();
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    return screen.getByRole('menu', { name: 'Row actions' });
  };

  afterEach(() => {
    vi.restoreAllMocks();
    // The prototype's own getter comes back once the stub is deleted.
    delete (HTMLElement.prototype as { scrollHeight?: number }).scrollHeight;
    globalThis.ResizeObserver = realObserver;
    observed = null;
    watched = [];
    disconnects = 0;
    viewport(realInnerHeight);
  });

  it('the Signals menu at 1440x900: no room for its content on either side, it stays below and scrolls', () => {
    viewport(900);
    const panel = place({ top: 110, bottom: 132 }, 1450);
    expect(panel.style.top).toBe(`${132 + 4}px`);
    expect(panel.style.maxHeight).toBe(`${900 - 132 - 12}px`);
  });

  it('no room on either side, a tiny window: below, at the 120 px floor', () => {
    viewport(150);
    const panel = place({ top: 60, bottom: 80 }, 1000);
    expect(panel.style.top).toBe(`${80 + 4}px`);
    expect(panel.style.maxHeight).toBe('120px');
  });

  it('above and taller than the room there: its head stays on screen (top = the edge margin)', () => {
    viewport(400);
    const panel = place({ top: 300, bottom: 320 }, 1000);
    expect(panel.style.maxHeight).toBe(`${300 - 12}px`);
    expect(panel.style.top).toBe('8px');
  });

  it('keeps its side while open: content that grows past the room below scrolls, no flip', () => {
    viewport(768);
    const panel = place({ top: 400, bottom: 420 }, 300);
    expect(panel.style.top).toBe(`${420 + 4}px`);
    contentHeight = 900;
    act(() => observed?.());
    expect(panel.style.top).toBe(`${420 + 4}px`);
    expect(panel.style.maxHeight).toBe(`${768 - 420 - 12}px`);
  });

  it('a shorter window re-caps the panel even when its top stays put', () => {
    viewport(768);
    const panel = place({ top: 100, bottom: 120 }, 300);
    viewport(600);
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });
    expect(panel.style.top).toBe(`${120 + 4}px`);
    expect(panel.style.maxHeight).toBe(`${600 - 120 - 12}px`);
  });

  it('stops watching its size when it closes', () => {
    place({ top: 100, bottom: 120 }, 300);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(disconnects).toBeGreaterThan(0);
  });

  it('below the trigger: capped to the room down to the window edge, and it scrolls inside', () => {
    const panel = place({ top: 100, bottom: 120 }, 300);
    const viewport = window.innerHeight;
    expect(panel).toHaveClass('overflow-y-auto');
    expect(panel.style.maxHeight).toBe(`${viewport - 120 - 4 - 8}px`);
    expect(panel.style.top).toBe(`${120 + 4}px`);
  });

  it('flips above when there is more room there, capped to that room', () => {
    const viewport = window.innerHeight;
    const panel = place({ top: viewport - 40, bottom: viewport - 20 }, 300);
    expect(panel.style.maxHeight).toBe(`${viewport - 40 - 4 - 8}px`);
    expect(panel.style.top).toBe(`${viewport - 40 - 300 - 4}px`);
  });

  it('is placed again when its content grows (a group opens)', () => {
    const viewport = window.innerHeight;
    const panel = place({ top: viewport - 40, bottom: viewport - 20 }, 300);
    expect(watched).toContain(panel);
    contentHeight = 400;
    act(() => observed?.());
    expect(panel.style.top).toBe(`${viewport - 40 - 400 - 4}px`);
  });
});

describe('MenuGroup arrows (a submenu for assistive tech)', () => {
  it('ArrowRight opens the row, ArrowLeft closes it; ArrowLeft inside goes back to the row and closes', async () => {
    const user = userEvent.setup();
    const { menu } = renderGroupMenu();
    const row = within(menu).getByRole('menuitem', { name: 'Citrus' });
    await vi.waitFor(() =>
      expect(within(menu).getByRole('menuitem', { name: 'First' })).toHaveFocus()
    );
    await user.keyboard('{ArrowDown}');
    await user.keyboard('{ArrowRight}');
    expect(row).toHaveAttribute('aria-expanded', 'true');
    expect(row).toHaveFocus();
    // Right on an open row keeps it open: it opens, it never toggles.
    await user.keyboard('{ArrowRight}');
    expect(row).toHaveAttribute('aria-expanded', 'true');
    await user.keyboard('{ArrowLeft}');
    expect(row).toHaveAttribute('aria-expanded', 'false');
    await user.keyboard('{ArrowRight}{ArrowDown}');
    expect(within(menu).getByRole('menuitemcheckbox', { name: 'Lemon' })).toHaveFocus();
    await user.keyboard('{ArrowLeft}');
    expect(row).toHaveFocus();
    expect(row).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('menu', { name: 'Fruit menu' })).toBeInTheDocument();
  });
});

describe('MenuItem states', () => {
  const renderItems = (items: React.ReactNode) => {
    render(
      <Menu
        ariaLabel="Items"
        trigger={({ toggle }) => <Button onClick={toggle}>Open items</Button>}
      >
        {items}
      </Menu>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Open items' }));
    return screen.getByRole('menu', { name: 'Items' });
  };

  it('a partly checked item is "mixed", with a dash where the tick goes', () => {
    const menu = renderItems(
      <MenuItem onSelect={vi.fn()} checked="mixed">
        Any reason
      </MenuItem>
    );
    const row = within(menu).getByRole('menuitemcheckbox', { name: 'Any reason' });
    expect(row).toHaveAttribute('aria-checked', 'mixed');
    expect(row.querySelector('.lucide-minus')).not.toBeNull();
    expect(row.querySelector('.lucide-check')).toBeNull();
  });

  it('each hint is its own item’s description', () => {
    const menu = renderItems(
      <>
        <MenuItem onSelect={vi.fn()} hint="first hint">
          One
        </MenuItem>
        <MenuItem onSelect={vi.fn()} hint="second hint">
          Two
        </MenuItem>
      </>
    );
    const one = within(menu).getByRole('menuitem', { name: 'One', description: 'first hint' });
    const two = within(menu).getByRole('menuitem', { name: 'Two', description: 'second hint' });
    expect(one.getAttribute('aria-describedby')).not.toBe(two.getAttribute('aria-describedby'));
  });

  it('`wrap`: a long label runs to two lines instead of being cut off; the name keeps all of it', () => {
    const long = 'A long label that would not fit on one line of a narrow menu panel at all';
    const menu = renderItems(
      <MenuItem onSelect={vi.fn()} wrap>
        {long}
      </MenuItem>
    );
    const row = within(menu).getByRole('menuitem', { name: long });
    const text = within(row).getByText(long);
    expect(text).toHaveClass('line-clamp-2');
    expect(text).not.toHaveClass('truncate');
  });
});

describe('MenuItem keepOpen focus', () => {
  it('a pick that keeps the menu open leaves focus on that item, without scrolling the panel', async () => {
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    render(
      <Menu
        ariaLabel="Picks"
        trigger={({ toggle }) => <Button onClick={toggle}>Open picks</Button>}
      >
        <MenuItem onSelect={vi.fn()} checked={false} keepOpen>
          Alpha
        </MenuItem>
        <MenuItem onSelect={vi.fn()} checked={false} keepOpen>
          Beta
        </MenuItem>
      </Menu>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Open picks' }));
    const beta = screen.getByRole('menuitemcheckbox', { name: 'Beta' });
    await vi.waitFor(() =>
      expect(screen.getByRole('menuitemcheckbox', { name: 'Alpha' })).toHaveFocus()
    );
    const panel = screen.getByRole('menu', { name: 'Picks' });
    panel.scrollTop = 50;
    focus.mockClear();
    fireEvent.click(beta);
    await vi.waitFor(() => expect(beta).toHaveFocus());
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(focus.mock.contexts).not.toContain(
      screen.getByRole('menuitemcheckbox', { name: 'Alpha' })
    );
    expect(panel.scrollTop).toBe(50);
    focus.mockRestore();
  });

  it('a stepped picker: the picked item is gone, so focus goes to the next step’s first row', async () => {
    const Stepped = () => {
      const [step, setStep] = useState(1);
      return (
        <Menu
          ariaLabel="Steps"
          trigger={({ toggle }) => <Button onClick={toggle}>Open steps</Button>}
        >
          {step === 1 ? (
            <MenuItem key="one" onSelect={() => setStep(2)} keepOpen>
              Filter by status
            </MenuItem>
          ) : (
            <>
              <MenuItem key="open" onSelect={vi.fn()}>
                Open
              </MenuItem>
              <MenuItem key="closed" onSelect={vi.fn()}>
                Closed
              </MenuItem>
            </>
          )}
        </Menu>
      );
    };
    render(<Stepped />);
    fireEvent.click(screen.getByRole('button', { name: 'Open steps' }));
    // The menu's own first focus lands before the pick, so it cannot stand in for the fallback.
    await vi.waitFor(() =>
      expect(screen.getByRole('menuitem', { name: 'Filter by status' })).toHaveFocus()
    );
    fireEvent.click(screen.getByRole('menuitem', { name: 'Filter by status' }));
    await vi.waitFor(() => expect(screen.getByRole('menuitem', { name: 'Open' })).toHaveFocus());
  });
});
