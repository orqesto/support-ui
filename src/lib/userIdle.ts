/**
 * Is anybody using THIS tab? The one source for the whole app (a poller never keeps its own timer).
 *
 * A tab nobody touched for 10 minutes is idle, whether it is visible or hidden: a locked laptop
 * often stays "visible". An idle tab sends no request, so the database behind the server can
 * sleep. The first input — or the person coming back to the tab —
 * makes it active again, at once, before the input does anything else.
 *
 * Time is read from the clocks, not counted by timers: a background tab's timers run late and a
 * sleeping laptop's do not run at all, so `isUserIdle()` also decides when it is asked.
 */

export const USER_IDLE_AFTER_MS = 10 * 60 * 1000;

/**
 * Work the person started (an import, an upload being processed, a send) may keep asking for its
 * progress while the tab is idle — this long, so a run that never ends cannot keep the database up.
 */
export const WORK_WHILE_IDLE_LIMIT_MS = 60 * 60 * 1000;

type Listener = (idle: boolean) => void;

type Moment = { wall: number; mono: number };
const now = (): Moment => ({
  wall: Date.now(),
  mono: typeof performance === 'undefined' ? 0 : performance.now(),
});

/**
 * The longer of the two clocks. The wall clock may be set back (it would never reach the limit);
 * the other one stops while some machines sleep.
 */
const since = (from: Moment): number => {
  const current = now();
  return Math.max(0, current.wall - from.wall, current.mono - from.mono);
};

let started = false;
let idle = false;
let lastInput: Moment = now();
let lastHandsInput: Moment = lastInput;
let idleFrom: Moment = lastInput;
let timer: ReturnType<typeof setTimeout> | null = null;
let teardown: (() => void)[] = [];
const listeners = new Set<Listener>();

const setIdle = (next: boolean): void => {
  if (idle === next) return;
  idle = next;
  if (next) idleFrom = now();
  // A listener that throws must not stop the rest: the next one may be the held requests.
  [...listeners].forEach((listener) => {
    try {
      listener(next);
    } catch {
      /* the other listeners still run */
    }
  });
};

const arm = (): void => {
  if (timer !== null) clearTimeout(timer);
  timer = setTimeout(check, Math.max(1_000, USER_IDLE_AFTER_MS - since(lastInput)));
};

const check = (): void => {
  timer = null;
  if (!started || idle) return;
  if (since(lastInput) >= USER_IDLE_AFTER_MS) setIdle(true);
  else arm();
};

/** Is this tab idle, by the clock, right now? */
export const isUserIdle = (): boolean => {
  if (started && !idle && since(lastInput) >= USER_IDLE_AFTER_MS) setIdle(true);
  return idle;
};

/** The last decided state, with no side effect (for rendering). */
export const userIdleSnapshot = (): boolean => idle;

/** May a progress read of work in progress still go out? Always while active. */
export const workMayPoll = (): boolean =>
  !isUserIdle() || since(idleFrom) < WORK_WHILE_IDLE_LIMIT_MS;

/** Called after every change, in the order the listeners were added. */
export const onUserIdleChange = (listener: Listener): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Resolves at once while active, otherwise at the first input. */
export const whenUserActive = (): Promise<void> => {
  if (!isUserIdle()) return Promise.resolve();
  return new Promise((resolve) => {
    const stop = onUserIdleChange((next) => {
      if (next) return;
      stop();
      resolve();
    });
  });
};

/**
 * `hands`: a key, the pointer, a touch — somebody is at the computer. `presence`: the window got
 * the focus or the tab came to the front, which a notification or a waking screen does with nobody
 * there. Both wake an idle tab's reads; only hands keep a session signed in (idleSignOut.ts).
 */
export type InputKind = 'hands' | 'presence';
type InputListener = (event: Event | undefined, kind: InputKind) => void;
const inputListeners = new Set<InputListener>();
/** Called at every input, BEFORE it counts: `msSinceHandsInput()` still gives the quiet time it ends. */
export const onUserInput = (listener: InputListener): (() => void) => {
  inputListeners.add(listener);
  return () => inputListeners.delete(listener);
};

/** How long nobody has touched this tab, by the clocks. */
export const msSinceInput = (): number => since(lastInput);
/** The same for input by hand only: the window's focus and the tab coming to the front do not count. */
export const msSinceHandsInput = (): number => since(lastHandsInput);

/** The person did something in this tab. */
export const noteUserInput = (event?: Event, kind: InputKind = 'hands'): void => {
  if (!started) return;
  inputListeners.forEach((listener) => listener(event, kind));
  // Slept past the limit with no timer run: idle first, so everything that resumes does resume.
  isUserIdle();
  lastInput = now();
  if (kind === 'hands') lastHandsInput = lastInput;
  if (idle) setIdle(false);
  // Not on every key press: the running timer re-arms itself from `lastInput`.
  if (timer === null) arm();
};

/**
 * Not `scroll`: a page also scrolls by itself (a list that grew). Wheel, touch, keys and the
 * pointer cover scrolling by hand. `click` only as the browser's own (a screen reader's press):
 * the app clicks hidden download links itself.
 */
const INPUT_EVENTS = [
  'pointerdown',
  'mousedown',
  'keydown',
  'input',
  'wheel',
  'touchstart',
  'touchmove',
  'paste',
  'drop',
] as const;

export const startUserIdleWatch = (): void => {
  if (started || typeof window === 'undefined') return;
  started = true;
  idle = false;
  lastInput = now();
  lastHandsInput = lastInput;

  const options: AddEventListenerOptions = { passive: true, capture: true };
  const listen = (target: EventTarget, name: string, handler: (event: Event) => void) => {
    target.addEventListener(name, handler, options);
    teardown.push(() => target.removeEventListener(name, handler, options));
  };

  INPUT_EVENTS.forEach((name) => listen(window, name, (event) => noteUserInput(event)));
  listen(window, 'click', (event) => {
    if (event.isTrusted) noteUserInput();
  });

  // Browsers send a move with unchanged coordinates when the page changes under a still pointer.
  let lastPoint: string | null = null;
  const onMove = (event: Event) => {
    const { screenX, screenY } = event as MouseEvent;
    const point = `${screenX},${screenY}`;
    if (point === lastPoint) return;
    // The first one after a load only says where the pointer is: a page that loads under a still
    // pointer gets one too. A hand that moves sends the next at once.
    const first = lastPoint === null;
    lastPoint = point;
    if (!first) noteUserInput();
  };
  listen(window, 'pointermove', onMove);

  // The person came to this tab: its window got the focus, or it was brought to the front.
  listen(window, 'focus', (event) => {
    if (!(event.target instanceof Node)) noteUserInput(undefined, 'presence');
  });
  // A press inside an embedded frame (a PDF, a preview) is not heard here; the focus moving into it
  // is. `blur` comes before the focus has moved, so it is read a moment later.
  listen(window, 'blur', () => {
    setTimeout(() => {
      if (document.activeElement instanceof HTMLIFrameElement) noteUserInput();
    }, 0);
  });
  listen(document, 'visibilitychange', () => {
    if (document.visibilityState === 'visible') noteUserInput(undefined, 'presence');
  });
  arm();
};

/** Test seam: forget everything; not idle and not watching. */
export const stopUserIdleWatch = (): void => {
  if (timer !== null) clearTimeout(timer);
  timer = null;
  teardown.forEach((undo) => undo());
  teardown = [];
  started = false;
  idle = false;
};
