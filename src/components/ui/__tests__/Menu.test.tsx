import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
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
      disconnect() {}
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
