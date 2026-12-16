import { useEffect, useState } from 'react';

/**
 * Is the app bundle this tab loaded still the deployed one? The entry script the page started
 * with (`/assets/index-<hash>.js`) is compared with the one a fresh, uncached `/index.html` names:
 * a deploy changes the hash, so a different name means this tab runs an old bundle and a hard
 * refresh loads the new one.
 *
 * - 'checking' — no answer yet.
 * - 'current'  — same entry script.
 * - 'stale'    — the host now serves a different entry script.
 * - 'unknown'  — no verdict: the read failed, the page names no entry script, or this tab has none
 *   to compare (the dev server). Never a false alarm.
 *
 * Asked on mount and when the window gets the focus back — at most once per CHECK_MIN_INTERVAL_MS,
 * so tabbing in and out does not send a read each time. Same-origin plain `fetch`: the page's own
 * host, no API, no credentials.
 */
export type BundleFreshness = 'checking' | 'current' | 'stale' | 'unknown';

export const CHECK_MIN_INTERVAL_MS = 5 * 60 * 1000;

const ENTRY_SELECTOR = 'script[type="module"][src]';

/** The entry script a document names, as its `src` attribute ('/assets/index-abc.js'), or null. */
export const entryScriptOf = (doc: Document | null): string | null => {
  const src = doc?.querySelector(ENTRY_SELECTOR)?.getAttribute('src') ?? null;
  // A built entry lives under /assets/; anything else (the dev server's /src/main.tsx) has no hash.
  return src?.includes('/assets/') ? src : null;
};

const servedEntryScript = async (): Promise<string | null> => {
  const response = await fetch(`${import.meta.env.BASE_URL}index.html`, {
    cache: 'no-store',
    credentials: 'omit',
  });
  if (!response.ok) return null;
  const html = await response.text();
  return entryScriptOf(new DOMParser().parseFromString(html, 'text/html'));
};

export const checkBundleFreshness = async (): Promise<BundleFreshness> => {
  const loaded = entryScriptOf(document);
  if (!loaded) return 'unknown';
  try {
    const served = await servedEntryScript();
    if (!served) return 'unknown';
    return served === loaded ? 'current' : 'stale';
  } catch {
    return 'unknown';
  }
};

export const useStaleBundle = (): BundleFreshness => {
  const [freshness, setFreshness] = useState<BundleFreshness>('checking');

  useEffect(() => {
    let alive = true;
    let lastAsked = -Infinity;
    const ask = () => {
      const now = Date.now();
      if (now - lastAsked < CHECK_MIN_INTERVAL_MS) return;
      lastAsked = now;
      void checkBundleFreshness().then((next) => {
        // Once stale, stays stale: a later failed read is no reason to drop the hint.
        if (alive) setFreshness((prev) => (prev === 'stale' && next === 'unknown' ? prev : next));
      });
    };
    ask();
    window.addEventListener('focus', ask);
    return () => {
      alive = false;
      window.removeEventListener('focus', ask);
    };
  }, []);

  return freshness;
};
