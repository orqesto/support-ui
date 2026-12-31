/*
  Unsent editor text kept in THIS browser, so a closed panel, a page change or a phone browser
  killing the background tab does not lose what the agent typed (owner request 2026-11-09).

  Browser-only on purpose: no server writes while typing. A draft stays on the device it was
  written on. Keyed by user + workspace + the place it was written (thread, ticket, …), so it never
  shows for another person or in another workspace; sign-out removes all of them (shared computers)
  and an entry older than a week is dropped when read.

  When a login ends without a sign-out (it expired), the drafts are kept for 24 hours, so the person
  finds them the next morning (owner, 2026-12-04). They are removed earlier at sign-out, when someone
  else signs in, and when the server says access was removed or refused.
*/
import { getAccessIssuedAt, getAccessTtlMs } from './sessionClock';

const PREFIX = 'odly:unsent-draft:v1:';
export const UNSENT_DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** How long drafts are kept after a login ended without a sign-out. */
export const KEPT_AFTER_LOGIN_MS = 24 * 60 * 60 * 1000;
/** When the login ended. Not under PREFIX: it is not a draft. */
const LOGIN_ENDED_KEY = 'odly:unsent-draft-login-ended:v1';
/** The server said the login was revoked: no tab keeps or writes drafts until the next sign-in. */
const LOGIN_REVOKED_KEY = 'odly:unsent-draft-login-revoked:v1';

/** When someone last signed in on this browser, for every tab. */
const SIGNED_IN_KEY = 'odly:unsent-draft-signed-in:v1';
/** This tab knows of a revocation even when storage refused the mark. */
let revokedHere = false;

const loginRevoked = (): boolean => {
  if (revokedHere) return true;
  try {
    const store = storage();
    return store !== null && store.getItem(LOGIN_REVOKED_KEY) !== null;
  } catch {
    // Not readable: a revocation cannot be known, nor can drafts be kept.
    return false;
  }
};

/** When this browser last ended a session by itself, after idle time (lib/idleSignOut). */
const IDLE_SIGN_OUT_KEY = 'odly:unsent-draft-idle-sign-out:v1';
export const noteIdleSignOut = (now = Date.now()): void => {
  try {
    storage()?.setItem(IDLE_SIGN_OUT_KEY, String(now));
  } catch {
    // Storage blocked: there are no drafts either.
  }
};
const idleSignOutJustNow = (now: number): boolean => {
  try {
    return Math.abs(now - Number(storage()?.getItem(IDLE_SIGN_OUT_KEY))) < 60_000;
  } catch {
    return false;
  }
};

/** Someone signed in on this browser after this moment (a renewal asked before it is stale). */
export const signedInSince = (moment: number): boolean => {
  try {
    const at = Number(storage()?.getItem(SIGNED_IN_KEY));
    return Number.isFinite(at) && at > moment;
  } catch {
    return false;
  }
};
// A pasted page of HTML is fine; a runaway entry must not eat the origin's ~5 MB quota.
const MAX_STORED_CHARS = 500_000;

type StoredDraft<T> = { savedAt: number; data: T };

const storage = (): Storage | null => {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    // Blocked site data (some private modes, strict settings): the feature is simply off.
    return null;
  }
};

export const unsentDraftKey = (
  userId: number | null | undefined,
  workspaceId: number | null | undefined,
  scope: string
): string | null =>
  userId === null || userId === undefined
    ? null
    : `${PREFIX}${userId}:${workspaceId ?? 'none'}:${scope}`;

export const removeUnsentDraft = (key: string): void => {
  try {
    storage()?.removeItem(key);
  } catch {
    /* nothing to do */
  }
};

export function readUnsentDraft<T>(key: string, now = Date.now()): T | null {
  try {
    const raw = storage()?.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredDraft<T>> | null;
    if (!parsed || typeof parsed.savedAt !== 'number' || parsed.data === undefined) {
      removeUnsentDraft(key);
      return null;
    }
    if (now - parsed.savedAt > UNSENT_DRAFT_TTL_MS) {
      removeUnsentDraft(key);
      return null;
    }
    return parsed.data;
  } catch {
    removeUnsentDraft(key);
    return null;
  }
}

export function writeUnsentDraft<T>(key: string, data: T, now = Date.now()): void {
  // A tab still open after another learnt of the revocation must not write the words back.
  if (loginRevoked()) return;
  try {
    const raw = JSON.stringify({ savedAt: now, data } satisfies StoredDraft<T>);
    // Too big to keep: drop the older copy too, so an outdated version never comes back.
    if (raw.length > MAX_STORED_CHARS) removeUnsentDraft(key);
    else storage()?.setItem(key, raw);
  } catch {
    // Quota full or storage blocked: typing must never fail because of this.
  }
}

const ownKeys = (): string[] => {
  const store = storage();
  if (!store) return [];
  const keys: string[] = [];
  try {
    for (let index = 0; index < store.length; index += 1) {
      const key = store.key(index);
      if (key?.startsWith(PREFIX)) keys.push(key);
    }
  } catch {
    return [];
  }
  return keys;
};

/*
  Places whose text is being sent right now. Module state, not the component's: the send may finish
  after the editor closed, and until it does no save may put the text back (it would come back as
  "unsent" after it went out).
*/
const sending = new Set<string>();
export const markUnsentDraftSending = (key: string, on: boolean): void => {
  if (on) sending.add(key);
  else sending.delete(key);
};
export const isUnsentDraftSending = (key: string): boolean => sending.has(key);

// Bumped by sign-out: a save queued before it (the last keystrokes, written on unmount/pagehide)
// belongs to the signed-out person and must not land after the wipe.
let generation = 0;
export const unsentDraftGeneration = (): number => generation;

/** Sign-out: the next person on this browser must not see the previous one's words. */
export const clearAllUnsentDrafts = (): void => {
  generation += 1;
  sending.clear();
  ownKeys().forEach(removeUnsentDraft);
  removeUnsentDraft(LOGIN_ENDED_KEY);
};

const loginEndedAt = (): number | null => {
  try {
    const value = Number(storage()?.getItem(LOGIN_ENDED_KEY));
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
};

/** Drafts kept after a login ended are removed once 24 hours have passed since it ended. */
export const sweepKeptUnsentDrafts = (now = Date.now()): void => {
  const endedAt = loginEndedAt();
  if (endedAt !== null && now - endedAt > KEPT_AFTER_LOGIN_MS) clearAllUnsentDrafts();
};

const newestSave = (): number => {
  let newest = 0;
  for (const key of ownKeys()) {
    try {
      const savedAt = (JSON.parse(storage()?.getItem(key) ?? '') as { savedAt?: unknown })?.savedAt;
      if (typeof savedAt === 'number' && savedAt > newest) newest = savedAt;
    } catch {
      /* not readable: says nothing about when */
    }
  }
  return newest;
};

/**
 * The login ended, and nobody signed out: the drafts stay for 24 hours from its end. The app often
 * learns this late (a tab closed on Friday, opened on Monday), so the end is the last moment the
 * login was seen working here: the end of the last access token, or the last draft saved, whichever
 * is later, and never later than now.
 */
export const noteLoginEnded = (now = Date.now()): void => {
  if (loginEndedAt() === null) {
    const issuedAt = getAccessIssuedAt();
    const tokenEnd = issuedAt === null ? 0 : issuedAt + getAccessTtlMs();
    const lastSeen = Math.max(tokenEnd, newestSave()) || now;
    try {
      storage()?.setItem(LOGIN_ENDED_KEY, String(Math.min(lastSeen, now)));
    } catch {
      // Storage blocked: there are no drafts either.
    }
  }
  sweepKeptUnsentDrafts(now);
};

/**
 * Someone signed in. Another person's unsent text is removed. The same person gets theirs back,
 * unless the 24 hours after their last login had already passed.
 */
export const clearUnsentDraftsOfOthers = (userId: number, now = Date.now()): void => {
  sweepKeptUnsentDrafts(now);
  removeUnsentDraft(LOGIN_ENDED_KEY);
  removeUnsentDraft(LOGIN_REVOKED_KEY);
  revokedHere = false;
  try {
    storage()?.setItem(SIGNED_IN_KEY, String(now));
  } catch {
    // Storage blocked: there are no drafts either.
  }
  ownKeys()
    .filter((key) => !key.startsWith(`${PREFIX}${userId}:`))
    .forEach(removeUnsentDraft);
};

/**
 * The server said the login was revoked (sign-out elsewhere, password change, account disabled or
 * removed): every draft goes, and every tab of this browser follows until someone signs in.
 */
export const forgetDraftsOfRevokedLogin = (askedAt: number, now = Date.now()): boolean => {
  // The answer is about a login that was replaced while it travelled: the new one stays untouched.
  if (signedInSince(askedAt)) return false;
  // This browser ended the session itself after idle time: another tab's request may hear "revoked".
  if (idleSignOutJustNow(now)) return false;
  clearAllUnsentDrafts();
  revokedHere = true;
  try {
    storage()?.setItem(LOGIN_REVOKED_KEY, String(now));
  } catch {
    // Not written: this tab still refuses writes (revokedHere); other tabs learn it themselves.
  }
  return true;
};

/** The server says this person is no longer a member of the workspace: its drafts go. */
export const clearUnsentDraftsOfWorkspace = (userId: number, workspaceId: number): void => {
  ownKeys()
    .filter((key) => key.startsWith(`${PREFIX}${userId}:${workspaceId}:`))
    .forEach(removeUnsentDraft);
};

/**
 * Sent: the copy is replaced by a marker carrying only a fingerprint of what went out (no text),
 * so another tab still showing the same words can tell they were sent. Read as "nothing kept".
 */
export const markUnsentDraftSent = (key: string, fingerprint: string, now = Date.now()): void => {
  try {
    storage()?.setItem(key, JSON.stringify({ savedAt: now, sent: fingerprint }));
  } catch {
    removeUnsentDraft(key);
  }
};

/** The fingerprint in a sent marker (a `storage` event's newValue), or null. */
export const sentFingerprintOf = (raw: string | null): string | null => {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { sent?: unknown } | null;
    return typeof parsed?.sent === 'string' ? parsed.sent : null;
  } catch {
    return null;
  }
};

/** A short, non-reversible fingerprint (FNV-1a) — enough to compare, never the words themselves. */
export const draftFingerprint = (text: string): string => {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${text.length}:${(hash >>> 0).toString(36)}`;
};

/** Drops week-old entries for places never reopened (reading drops only the one it reads). */
export const pruneUnsentDrafts = (now = Date.now()): void => {
  ownKeys().forEach((key) => readUnsentDraft(key, now));
};

let prunedThisLoad = false;
/** Once per page load, at app start (and by the first editor, for safety): old drafts go. */
export const pruneUnsentDraftsOnce = (): void => {
  if (prunedThisLoad) return;
  prunedThisLoad = true;
  sweepKeptUnsentDrafts();
  pruneUnsentDrafts();
};

/** Test seam: the once-per-page prune runs again. */
export const resetUnsentDraftPruneForTests = (): void => {
  prunedThisLoad = false;
  revokedHere = false;
};
