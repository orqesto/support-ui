/**
 * The first action after an idle period may come from a screen that is hours old: an idle tab reads
 * nothing (lib/userIdle). So the open record (a thread, a ticket) is read again at the first input,
 * and a write about it that was asked before that read answered waits for it. Nothing changed: the
 * write goes out. Something changed: the person is asked first. The wait is short and never blocks:
 * no answer in WAKE_CHECK_LIMIT_MS, or a failed read, and the write goes out as it would have.
 */
import type { InternalAxiosRequestConfig } from 'axios';
import { onUserIdleChange } from './userIdle';

export const WAKE_CHECK_LIMIT_MS = 5_000;
/** The change was drawn this long ago or less: the person cannot have read it yet. */
export const JUST_SHOWN_MS = 1_500;

export type OpenRecord = {
  /** Is this write about the record? */
  concerns: (path: string, data: unknown) => boolean;
  /** Reads the record again (and shows it). What changed, in words; null for nothing. */
  check: () => Promise<string | null>;
  /** "… Continue anyway?" */
  ask: (change: string) => Promise<boolean>;
};

type Running = { change: Promise<string | null>; answer: Promise<boolean> | null };

const records = new Set<OpenRecord>();
const running = new Map<OpenRecord, Running>();

const start = (record: OpenRecord): void => {
  let giveUp: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<null>((resolve) => {
    giveUp = setTimeout(() => resolve(null), WAKE_CHECK_LIMIT_MS);
  });
  const read = record.check().catch(() => null);
  const entry: Running = { change: Promise.race([read, limit]), answer: null };
  running.set(record, entry);
  void entry.change.then((change) => {
    clearTimeout(giveUp);
    const forget = () => {
      if (running.get(record) === entry) running.delete(record);
    };
    if (change === null) forget();
    else setTimeout(forget, JUST_SHOWN_MS);
  });
};

onUserIdleChange((idle) => {
  if (!idle) records.forEach(start);
});

export const openRecord = (record: OpenRecord): (() => void) => {
  records.add(record);
  return () => {
    records.delete(record);
    running.delete(record);
  };
};

/** Shaped like the server's own "someone got there first", so the reply's own dialog asks. */
const replyRefused = (change: string): Error => {
  const error = `${change} while you were away. Send anyway?`;
  return Object.assign(new Error(error), {
    status: 409,
    data: { success: false, code: 'REPLY_NEWER_EXISTS', error },
  });
};

const isReply = (path: string): boolean => /^\/api\/messages\/[^/]+\/reply/.test(path);

/** Request interceptor. Reads pass. */
export const checkFirstWrite = async (
  config: InternalAxiosRequestConfig
): Promise<InternalAxiosRequestConfig> => {
  const method = (config.method ?? 'get').toLowerCase();
  if (running.size === 0 || method === 'get' || method === 'head' || config.readOnly) return config;
  const path = (config.url ?? '').split('?')[0];
  for (const [record, entry] of [...running]) {
    if (!record.concerns(path, config.data)) continue;
    const change = await entry.change;
    if (change === null) continue;
    if (isReply(path)) {
      running.delete(record);
      throw replyRefused(change);
    }
    // Two writes of one action are one question.
    entry.answer ??= record.ask(change);
    const goOn = await entry.answer;
    running.delete(record);
    if (!goOn) throw new Error(`Not done. ${change} while you were away.`);
  }
  return config;
};
