/**
 * No request leaves an idle tab (lib/userIdle). Two parts, both used by the api-client:
 *
 * 1. A READ asked for while the tab is idle waits for the first input. Pollers stop by themselves;
 *    this is what catches the rest — a socket event that makes a list re-read itself, a retry, a
 *    reconnect — so nobody has to remember it. The read is not lost: it goes out on return.
 * 2. The reads that waited go out together, so equal ones share one request.
 *
 * A WRITE is never held: it is the person's own work finishing (a reply being sent, the next part
 * of an upload). Nothing in the app writes by itself except polls that stop when idle.
 */
import {
  AxiosError,
  CanceledError,
  type AxiosAdapter,
  type AxiosResponse,
  type InternalAxiosRequestConfig,
} from 'axios';
import { isUserIdle, onUserIdleChange, workMayPoll } from './userIdle';

declare module 'axios' {
  interface AxiosRequestConfig {
    /**
     * A progress read of work the person started: goes out while the tab is idle, until
     * WORK_WHILE_IDLE_LIMIT_MS. Never on a poll that has no end of its own.
     */
    duringIdle?: boolean;
  }
}

const isRead = (config: InternalAxiosRequestConfig): boolean => {
  const method = (config.method ?? 'get').toLowerCase();
  return method === 'get' || method === 'head' || config.readOnly === true;
};

/** Who is signed in. Given by the api-client: importing the store here would be an import cycle. */
let userId = (): number | null => null;
export const identifyHeldReads = (signedInUser: () => number | null): void => {
  userId = signedInUser;
};

type Held = { key: string; release: () => void; drop: () => void };
const held = new Set<Held>();
/** Per equal read, and in all: past these the OLDEST waiting one is cancelled. */
const MAX_EQUAL_HELD = 3;
const MAX_HELD = 200;

const makeRoomFor = (key: string): void => {
  const equal = [...held].filter((entry) => entry.key === key);
  if (equal.length >= MAX_EQUAL_HELD) equal[0].drop();
  else if (held.size >= MAX_HELD) [...held][0].drop();
};

onUserIdleChange((idle) => {
  if (idle) return;
  wokeAt = Date.now();
  const waiting = [...held];
  held.clear();
  waiting.forEach((entry) => entry.release());
});

/** Request interceptor; must run BEFORE the ones that renew the session and add headers. */
export const holdWhileIdle = (
  config: InternalAxiosRequestConfig
): InternalAxiosRequestConfig | Promise<InternalAxiosRequestConfig> => {
  askedAt.set(config, ++moment);
  if (!isUserIdle() || !isRead(config)) return config;
  if (config.duringIdle && workMayPoll()) return config;
  const askedBy = userId();
  return new Promise((resolve, reject) => {
    const { signal } = config;
    const cancel = () => reject(new CanceledError(undefined, config));
    if (signal?.aborted) return cancel();
    const key = JSON.stringify([config.method, config.url, config.params, config.data]);
    makeRoomFor(key);
    const entry: Held = {
      key,
      drop: () => {
        signal?.removeEventListener?.('abort', onAbort);
        held.delete(entry);
        cancel();
      },
      release: () => {
        signal?.removeEventListener?.('abort', onAbort);
        // Asked for the person who was signed in then, not for whoever is now.
        if (userId() !== askedBy) return cancel();
        released.add(config);
        resolve(config);
      },
    };
    const onAbort = () => {
      held.delete(entry);
      cancel();
    };
    signal?.addEventListener?.('abort', onAbort);
    held.add(entry);
  });
};

/** How long after the return equal reads are looked for. */
const SHARE_AFTER_WAKE_MS = 3_000;
let wokeAt = Number.NEGATIVE_INFINITY;
/** When each read was asked, and each shared request sent, on one counter. */
let moment = 0;
const askedAt = new WeakMap<InternalAxiosRequestConfig, number>();
/** Reads that waited for the return. */
const released = new WeakSet<InternalAxiosRequestConfig>();
/** Requests on their way, and when they were sent. */
const inFlight = new Map<string, { answer: Promise<AxiosResponse>; sentAt: number }>();

const CONTEXT_HEADERS = ['X-Organization-Context', 'X-Alliance-Context', 'X-Department-Context'];

const shareKey = (config: InternalAxiosRequestConfig): string | null => {
  // A binary buffer must not be shared.
  if (config.responseType === 'arraybuffer' || config.responseType === 'stream') return null;
  if (!released.has(config) && Date.now() - wokeAt > SHARE_AFTER_WAKE_MS) return null;
  return JSON.stringify([
    (config.method ?? 'get').toLowerCase(),
    config.url,
    config.params instanceof URLSearchParams ? config.params.toString() : config.params,
    typeof config.data === 'string' ? config.data : null,
    config.responseType,
    CONTEXT_HEADERS.map((name) => config.headers?.get?.(name) ?? null),
  ]);
};

/** The raw answer, copied: axios parses `data` in place, once per caller. */
const copyFor = (config: InternalAxiosRequestConfig) => (response: AxiosResponse) => ({
  ...response,
  config,
});
const copyErrorFor = (config: InternalAxiosRequestConfig) => (error: unknown) => {
  if (!(error instanceof AxiosError)) throw error;
  throw new AxiosError(
    error.message,
    error.code,
    config,
    error.request,
    error.response ? copyFor(config)(error.response) : undefined
  );
};

/** One caller's part of a shared request: its own abort ends its own wait, not the others'. */
const untilAborted = (
  config: InternalAxiosRequestConfig,
  shared: Promise<AxiosResponse>
): Promise<AxiosResponse> => {
  const { signal } = config;
  if (!signal) return shared;
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(new CanceledError(undefined, config));
    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener?.('abort', onAbort);
    const stop = () => {
      signal.removeEventListener?.('abort', onAbort);
    };
    void shared.then(resolve, (error: unknown) => reject(error as Error)).finally(stop);
  });
};

/** Wraps a transport: equal reads right after the return share one request. */
export const shareAfterWake =
  (transport: AxiosAdapter): AxiosAdapter =>
  (config) => {
    if (!isRead(config)) return transport(config);
    const key = shareKey(config);
    if (key === null) return transport(config);
    // Only a request sent AFTER this read was asked: one sent before may answer with data from
    // before the event or the click this read was asked for.
    let shared = inFlight.get(key);
    if (!shared || shared.sentAt < (askedAt.get(config) ?? ++moment)) {
      const sent = { answer: transport({ ...config, signal: undefined }), sentAt: ++moment };
      shared = sent;
      inFlight.set(key, sent);
      const forget = () => {
        if (inFlight.get(key) === sent) inFlight.delete(key);
      };
      sent.answer.then(forget, forget);
    }
    return untilAborted(config, shared.answer.then(copyFor(config), copyErrorFor(config)));
  };

/** Test seam: nothing waiting, nothing shared. */
export const resetIdleGate = (): void => {
  held.clear();
  inFlight.clear();
  wokeAt = Number.NEGATIVE_INFINITY;
};
