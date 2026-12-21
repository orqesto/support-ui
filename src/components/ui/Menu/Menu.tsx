import { Check, ChevronRight, Minus } from 'lucide-react';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/components/ui/Button';
import { cn } from '@/lib/utils';
import type { MenuGroupProps, MenuItemProps, MenuProps } from './menu.types';

const EDGE_MARGIN_PX = 8;
/** The panel never shrinks below this, even with the trigger at a window edge. */
const MIN_PANEL_HEIGHT_PX = 120;

const MenuCloseContext = createContext<() => void>(() => undefined);

type FocusMove = 'first' | 'last' | 'next' | 'prev';
const KEY_MOVES: Record<string, FocusMove | undefined> = {
  ArrowDown: 'next',
  ArrowUp: 'prev',
  Home: 'first',
  End: 'last',
};

/** Moves focus among the panel's enabled items, wrapping at the ends. */
const focusItem = (panel: HTMLElement | null, move: FocusMove) => {
  if (!panel) return;
  const items = Array.from(
    // A disabled item is aria-disabled (Buttons keep focus), not natively disabled: skip both.
    panel.querySelectorAll<HTMLElement>(
      '[role^="menuitem"]:not([disabled]):not([aria-disabled="true"])'
    )
  );
  if (!items.length) return;
  const at = items.indexOf(document.activeElement as HTMLElement);
  const index =
    move === 'first'
      ? 0
      : move === 'last'
        ? items.length - 1
        : move === 'next'
          ? (at + 1) % items.length
          : (at - 1 + items.length) % items.length;
  items[index].focus();
};

/** Whether the panel's focused row is fully inside the panel's visible box. */
const focusedRowInSight = (panel: HTMLElement | null): boolean => {
  const focused = document.activeElement;
  if (!panel || !(focused instanceof HTMLElement) || !panel.contains(focused)) return false;
  const box = panel.getBoundingClientRect();
  const row = focused.getBoundingClientRect();
  return row.top >= box.top && row.bottom <= box.bottom;
};

/**
 * The trigger is laid out on the page. A trigger in a part the page stopped showing (a column
 * that is `hidden xl:flex` once the window is narrower) has an all-zero rect, and a panel placed
 * from it would sit in the window's top-left corner. `checkVisibility` says so where the browser
 * has it; where it does not (jsdom, whose rects are zeros for every element) the trigger counts
 * as shown — a zero-rect test would close every menu there.
 */
const triggerShown = (root: HTMLElement) =>
  typeof root.checkVisibility !== 'function' || root.checkVisibility();

/**
 * An action menu: a trigger and a panel of items, portalled to <body> so a scroll container or
 * a table row's overflow never clips it. Closes on Escape, on a click outside, and when an item
 * runs. For picking a VALUE, use `Select`; this is for commands (Open, Copy link, Delete…) and
 * stepped pickers that are commands underneath (Filter by → Status → Open).
 */
export const Menu = ({
  trigger,
  children,
  ariaLabel,
  align = 'start',
  width = 240,
  className,
}: MenuProps) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLSpanElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  /** `keepFocused`: this placing follows a trigger that moved with the focused row in sight. */
  const [pos, setPos] = useState<{
    top: number;
    left: number;
    maxHeight: number;
    keepFocused: boolean;
  } | null>(null);
  /** The side chosen when the menu opened; kept while open, so a group opening never flips it. */
  const sideRef = useRef<'below' | 'above' | null>(null);
  /** Back to the control that opened the menu — keyboard users must not lose their place. */
  const focusTrigger = useCallback(() => {
    rootRef.current?.querySelector<HTMLElement>('button, [tabindex]')?.focus();
  }, []);
  const close = useCallback(() => {
    setOpen(false);
    focusTrigger();
  }, [focusTrigger]);
  const toggle = useCallback(() => setOpen((was) => !was), []);

  useLayoutEffect(() => {
    sideRef.current = null;
    if (!open || !rootRef.current) {
      setPos(null);
      return undefined;
    }
    const place = (keepFocused = false) => {
      if (!rootRef.current) return;
      // Its trigger is no longer shown: the menu closes, focus left alone (a hidden trigger
      // cannot take it).
      if (!triggerShown(rootRef.current)) {
        setOpen(false);
        return;
      }
      const rect = rootRef.current.getBoundingClientRect();
      const visibleWidth = document.documentElement.clientWidth;
      const wanted = align === 'end' ? rect.right - width : rect.left;
      const left = Math.max(
        EDGE_MARGIN_PX,
        Math.min(wanted, visibleWidth - width - EDGE_MARGIN_PX)
      );
      const panel = panelRef.current;
      // The content's own height (the cap below hides the rest), plus the panel's border.
      const height = panel ? panel.scrollHeight + panel.offsetHeight - panel.clientHeight : 0;
      const visibleHeight = document.documentElement.clientHeight || window.innerHeight;
      const roomBelow = visibleHeight - rect.bottom - 4 - EDGE_MARGIN_PX;
      const roomAbove = rect.top - 4 - EDGE_MARGIN_PX;
      // Flip above when it does not fit below and there is more room above — decided once per
      // opening; afterwards a panel that grows scrolls on its side.
      const below =
        sideRef.current === null
          ? height <= roomBelow || roomAbove <= roomBelow
          : sideRef.current === 'below';
      sideRef.current = below ? 'below' : 'above';
      // A panel taller than its room scrolls inside it (a long list, a group opened in place).
      const maxHeight = Math.max(MIN_PANEL_HEIGHT_PX, below ? roomBelow : roomAbove);
      const top = below
        ? rect.bottom + window.scrollY + 4
        : // Its bottom at the trigger, its top never above the window's edge (taller: the cap
          // makes it scroll), so the panel's head stays reachable.
          Math.max(EDGE_MARGIN_PX, rect.top - height - 4) + window.scrollY;
      // An unchanged place drops `keepFocused` with it: nothing moved, so no row is kept.
      const next = { top, left: left + window.scrollX, maxHeight, keepFocused };
      setPos((prev) =>
        prev?.top === next.top && prev.left === next.left && prev.maxHeight === next.maxHeight
          ? prev
          : next
      );
    };
    place();
    // A listener's event must not reach `keepFocused`.
    const placeAgain = () => place();
    window.addEventListener('scroll', placeAgain, true);
    window.addEventListener('resize', placeAgain);
    // The content grows or shrinks while open (a group opens in place): placed again, so a panel
    // above its trigger keeps its bottom edge there.
    const resized =
      typeof ResizeObserver === 'undefined' || !panelRef.current
        ? null
        : new ResizeObserver(() => place());
    if (resized && panelRef.current) resized.observe(panelRef.current);
    // The trigger can move with nothing scrolled or resized: a pick that adds a row above it (the
    // filter chips) shifts the page while the menu stays open. Followed each frame, cheaply: one
    // rect read, and a placing only when the trigger moved.
    // (A test that runs ALL timers under fake timers never ends while a menu is open: run only
    // the pending ones.)
    let frame = 0;
    let at = rootRef.current.getBoundingClientRect();
    const follow = () => {
      // Hidden with nothing resized or scrolled (a class change): closed, no frame asked again.
      if (rootRef.current && !triggerShown(rootRef.current)) {
        setOpen(false);
        return;
      }
      const rect = rootRef.current?.getBoundingClientRect();
      if (rect && (rect.top !== at.top || rect.left !== at.left)) {
        at = rect;
        // The focused row stays in sight only if it was in sight: a row the user scrolled away
        // from is left where it is.
        place(focusedRowInSight(panelRef.current));
      }
      frame = window.requestAnimationFrame(follow);
    };
    frame = window.requestAnimationFrame(follow);
    return () => {
      window.removeEventListener('scroll', placeAgain, true);
      window.removeEventListener('resize', placeAgain);
      resized?.disconnect();
      window.cancelAnimationFrame(frame);
    };
  }, [open, align, width]);

  // A trigger that moved shortens or moves the panel: the focused row, in sight before, stays in
  // sight (a pick near the bottom must not leave the row it just ticked under the panel's edge).
  // Only the panel scrolls, never the page; a page scroll alone does not come here.
  useLayoutEffect(() => {
    if (!pos?.keepFocused) return;
    const panel = panelRef.current;
    const focused = document.activeElement;
    if (!panel || !(focused instanceof HTMLElement) || !panel.contains(focused)) return;
    const box = panel.getBoundingClientRect();
    const row = focused.getBoundingClientRect();
    if (row.bottom > box.bottom) panel.scrollTop += row.bottom - box.bottom;
    else if (row.top < box.top) panel.scrollTop -= box.top - row.top;
  }, [pos]);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (rootRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        // The menu takes this Escape: a sheet or dialog behind it must not close too.
        event.stopPropagation();
        setOpen(false);
        focusTrigger();
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKey, true);
    // Focus moves into the menu, so arrow keys and Enter work at once (the panel is portalled to
    // the end of <body>; Tab from the trigger would never reach it).
    const focusTimer = setTimeout(() => focusItem(panelRef.current, 'first'));
    return () => {
      clearTimeout(focusTimer);
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open, focusTrigger]);

  return (
    <span ref={rootRef} className={cn('inline-flex relative', className)}>
      {trigger({ open, toggle })}
      {open &&
        createPortal(
          <div
            ref={panelRef}
            role="menu"
            aria-label={ariaLabel}
            style={{
              top: pos?.top ?? -9999,
              left: pos?.left ?? -9999,
              width,
              maxHeight: pos?.maxHeight,
            }}
            className="overflow-y-auto absolute z-[9999] p-1 rounded-lg border shadow-xl border-border bg-card text-card-foreground"
            onKeyDown={(event) => {
              const move = KEY_MOVES[event.key];
              if (!move) return;
              event.preventDefault();
              focusItem(panelRef.current, move);
            }}
          >
            <MenuCloseContext.Provider value={close}>
              {typeof children === 'function' ? children(close) : children}
            </MenuCloseContext.Provider>
          </div>,
          document.body
        )}
    </span>
  );
};

export const MenuItem = ({
  onSelect,
  children,
  icon,
  hint,
  checked,
  danger,
  disabled,
  keepOpen,
  wrap,
}: MenuItemProps) => {
  const close = useContext(MenuCloseContext);
  const hintId = useId();
  const checkable = checked !== undefined;
  return (
    <Button
      variant="ghost"
      role={checkable ? 'menuitemcheckbox' : 'menuitem'}
      aria-checked={checkable ? checked : undefined}
      aria-describedby={hint ? hintId : undefined}
      disabled={disabled}
      onClick={(event) => {
        const item = event.currentTarget as HTMLElement;
        const panel = item.closest<HTMLElement>('[role="menu"]');
        onSelect();
        if (!keepOpen) close();
        else
          setTimeout(() => {
            // Still there (a multi pick): keep the place, without scrolling the panel back up.
            // Gone (a stepped picker's next step): the step's first row.
            if (panel?.contains(item)) item.focus({ preventScroll: true });
            else focusItem(panel, 'first');
          });
      }}
      className={cn(
        // The focus ring sits inside the row: outside it, the panel's scroll edge clips it.
        'flex gap-2 justify-start items-center px-2 w-full h-auto font-normal text-left rounded-md min-h-[34px] text-[13px] focus-visible:ring-inset focus-visible:ring-offset-0',
        danger ? 'text-destructive hover:text-destructive' : 'text-foreground'
      )}
    >
      {checkable && (
        <span className="w-3.5 shrink-0 text-primary">
          {checked === 'mixed' ? (
            <Minus className="w-3.5 h-3.5" />
          ) : (
            checked && <Check className="w-3.5 h-3.5" />
          )}
        </span>
      )}
      {icon && (
        <span className="grid place-items-center shrink-0 text-muted-foreground">{icon}</span>
      )}
      {wrap ? (
        // A row that runs long: its hint goes on a line of its own under the label, so a label
        // and its hint side by side never squeeze the label onto two lines.
        <span className="flex flex-col flex-1 min-w-0">
          <span className="break-words line-clamp-2">{children}</span>
          {hint && (
            <span id={hintId} aria-hidden className="text-xs text-muted-foreground">
              {hint}
            </span>
          )}
        </span>
      ) : (
        <>
          <span className="flex-1 min-w-0 truncate">{children}</span>
          {hint && (
            // The item's description, not part of its name: "Needs review" + "no named reason"
            // read apart, not run together.
            <span
              id={hintId}
              aria-hidden
              className="ml-auto text-xs text-muted-foreground shrink-0"
            >
              {hint}
            </span>
          )}
        </>
      )}
    </Button>
  );
};

/**
 * A row that opens its items in place, under it — a submenu that also works where a flyout
 * cannot (a narrow screen). Opening it runs nothing and keeps the menu open; arrow keys reach the
 * items inside while it is open.
 */
export const MenuGroup = ({ label, defaultOpen = false, count = 0, children }: MenuGroupProps) => {
  const [open, setOpen] = useState(defaultOpen);
  const itemsId = useId();
  const rowRef = useRef<HTMLButtonElement>(null);
  const counted = !open && count > 0;
  return (
    <>
      <Button
        variant="ghost"
        role="menuitem"
        // Named in words, so the count reads apart: "Needs review, 1 selected".
        aria-label={counted ? `${label}, ${count} selected` : label}
        aria-expanded={open}
        aria-controls={open ? itemsId : undefined}
        ref={rowRef}
        onClick={() => setOpen((was) => !was)}
        onKeyDown={(event) => {
          // A submenu's keys: right opens, left closes.
          if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
          event.preventDefault();
          setOpen(event.key === 'ArrowRight');
        }}
        className="flex gap-2 justify-start items-center px-2 w-full h-auto font-normal text-left rounded-md min-h-[34px] text-[13px] text-foreground focus-visible:ring-inset focus-visible:ring-offset-0"
      >
        <span className="w-3.5 shrink-0" />
        <span className="flex-1 min-w-0 truncate">{label}</span>
        {counted && (
          <span className="ml-auto text-xs font-semibold text-primary shrink-0">{count}</span>
        )}
        <ChevronRight
          aria-hidden
          className={cn(
            'w-3.5 h-3.5 shrink-0 text-muted-foreground transition-transform',
            open && 'rotate-90'
          )}
        />
      </Button>
      {open && (
        <div
          id={itemsId}
          role="group"
          aria-label={label}
          className="pl-4"
          onKeyDown={(event) => {
            // Left from an item inside: back to the row, which closes.
            if (event.key !== 'ArrowLeft') return;
            event.preventDefault();
            rowRef.current?.focus();
            setOpen(false);
          }}
        >
          {children}
        </div>
      )}
    </>
  );
};

export const MenuLabel = ({ children }: { children: ReactNode }) => (
  <div className="px-2 pt-2 pb-1 text-[10.5px] font-semibold tracking-wider uppercase font-display text-muted-foreground">
    {children}
  </div>
);

export const MenuSeparator = () => <div role="separator" className="my-1 h-px bg-border" />;

export const MenuNote = ({ children }: { children: ReactNode }) => (
  <p className="px-2 py-1.5 text-xs leading-snug text-muted-foreground">{children}</p>
);
