/**
 * A tab nobody touches sends nothing (lib/userIdle). Reads are held by the api-client's gate, so a
 * poller cannot wake an idle tab's server — but it must not be written as if it could: a timer that
 * repeats uses `useVisiblePolling`, and every request goes through `apiClient`.
 *
 * This lists, with its reason, every place that does something else. A new one fails here: use
 * `useVisiblePolling` (or `refetchInterval`, which pauses by itself), or add it with a reason why
 * an idle tab still sends nothing.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '..');

/** Code only: comments blanked, so a word in prose is not a finding. */
export const codeOnly = (source: string): string =>
  source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/[^\n]*/g, '$1');

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : files(path);
    return /\.tsx?$/.test(entry.name) && !/\.(test|spec)\.tsx?$/.test(entry.name) ? [path] : [];
  });

const sources = files(SRC)
  .map((path) => ({ name: relative(SRC, path), code: codeOnly(readFileSync(path, 'utf8')) }))
  .filter(({ name }) => !name.startsWith('test/') && !name.startsWith('types/generated/'));

const count = (pattern: RegExp) =>
  Object.fromEntries(
    sources
      .map(({ name, code }) => [name, code.match(pattern)?.length ?? 0] as const)
      .filter(([, found]) => found > 0)
  );

type Rule = { what: string; pattern: RegExp; allowed: Record<string, number>; sample: string };

const RULES: Rule[] = [
  {
    what: 'setInterval',
    pattern: /\bsetInterval\s*\(/g,
    sample: 'window.setInterval(tick, 1)',
    allowed: {
      // The gated poller itself.
      'hooks/useVisiblePolling.ts': 1,
      // No request: redraws the WhatsApp time left; marks silent runs; re-reads the clock.
      'features/messages/components/messageDetail/useReplyComposerState.ts': 1,
      'hooks/useEmailProcessingSessions.ts': 1,
      'features/messages/presence/usePresenceReporter.ts': 1,
      // Socket only, and only for watched threads: an idle tab watches none (usePresenceWatch).
      'features/messages/presence/presenceArbiter.ts': 1,
      // 12 reads in the minute after "check mail" was clicked, then it ends.
      'pages/DashboardPage.tsx': 1,
      // No request: counts the last minute before the automatic sign-out down.
      'components/shared/IdleSignOutWarning.tsx': 1,
    },
  },
  {
    what: 'react-query polling that ignores focus (and so idle)',
    pattern: /refetchIntervalInBackground\s*:(?!\s*false)/g,
    sample: 'refetchIntervalInBackground: true',
    // Once a day, just after 00:00 UTC; the gate holds it while idle.
    allowed: { 'pages/console/PlatformAiSpend.tsx': 1 },
  },
  {
    what: 'a request that does not go through apiClient',
    pattern:
      /(?<![.\w])fetch\s*\(|window\.fetch\s*\(|new XMLHttpRequest|new EventSource|sendBeacon\s*\(|new WebSocket\s*\(|serviceWorker\.register|\baxios\s*\.\s*(get|post|put|patch|delete|request|head)\b|\baxios\s*\(|axios\.create\s*\(/g,
    sample: 'fetch("/api/x")',
    // The client, and the session renewal (never asked for by an idle tab).
    allowed: {
      'lib/api-client.ts': 3,
      // The app's own /index.html (same origin, not the API), on mount and on focus at most once
      // per 5 minutes: focus means the person is back, so an idle tab asks nothing.
      'hooks/useStaleBundle.ts': 1,
    },
  },
  {
    what: 'a progress read allowed while idle',
    pattern: /duringIdle\s*:\s*true|work\s*:\s*true|[^.\w]work\s*=\s*true/g,
    sample: 'duringIdle: true',
    allowed: {
      // Each follows work the person started, ends with it, and stops after an hour of idle.
      'features/settings/components/DocumentationSettings.tsx': 2, // an upload being processed
      'features/settings/components/zendeskImport/ZendeskImportSettings.tsx': 4, // an import
      'services/importProgress.service.ts': 1, // a mailbox import
      'services/countJobApi.ts': 1, // a mailbox count before an import
      // `useVisiblePolling` passes the option on; a ticket reply still going out.
    },
  },
  {
    what: 'a window/document event that can start reads (focus, visibility, online)',
    pattern: /addEventListener\(\s*['"](visibilitychange|focus|online|pageshow)['"]/g,
    sample: "window.addEventListener('focus', read)",
    allowed: {
      'hooks/useVisiblePolling.ts': 1,
      'hooks/useCoalescedRefresh.ts': 1,
      'lib/sessionRenewal.ts': 1,
      'features/messages/components/messageDetail/useSendingRecheck.ts': 1,
      // After a FAILED read only; the person is back, so the tab is not idle.
      'features/messages/components/messageDetail/useNoReplyNote.ts': 1,
      'features/messages/presence/usePresenceReporter.ts': 1, // socket only
      'hooks/useUnsentDraft.ts': 1, // saves to this browser
      'hooks/useStaleBundle.ts': 1, // one /index.html read, at most every 5 minutes
      // `online`: one write, signed out only — ends a session the server could not be told about
      // earlier. `pageshow`: no request — a page the browser kept after its sign-out loads again.
      'lib/idleSignOut.ts': 2,
    },
  },
];

/** The function a `setTimeout` sits in, by the name it is called by (`const run = useCallback(…)`). */
const nameOf = (fn: ts.Node): string | null => {
  const own = (fn as ts.FunctionDeclaration).name;
  if (own && ts.isIdentifier(own)) return own.text;
  let parent = fn.parent;
  while (ts.isCallExpression(parent) || ts.isParenthesizedExpression(parent))
    parent = parent.parent;
  return ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name) ? parent.name.text : null;
};
const bare = (name: string) => name.replace(/Ref$/, '');

/** How many `setTimeout`s call a function they sit in: a poll made of timeouts, GET or POST. */
export const selfRepeating = (code: string): number => {
  const file = ts.createSourceFile('x.tsx', code, ts.ScriptTarget.Latest, true);
  let found = 0;
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && /(^|\.)setTimeout$/.test(node.expression.getText())) {
      const around = new Set<string>();
      for (let up = node.parent; up; up = up.parent) {
        const name = ts.isFunctionLike(up) ? nameOf(up) : null;
        if (name) around.add(bare(name));
      }
      let repeats = false;
      const look = (inner: ts.Node): void => {
        if (ts.isIdentifier(inner) && around.has(bare(inner.text))) repeats = true;
        ts.forEachChild(inner, look);
      };
      if (node.arguments[0]) look(node.arguments[0]);
      if (repeats) found += 1;
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
};

describe('nothing polls an idle tab', () => {
  it('control: the scan reads the app', () => {
    expect(sources.length).toBeGreaterThan(1_000);
    expect(count(/useVisiblePolling\s*\(/g)).toHaveProperty(['hooks/useNow.ts']);
  });

  it.each(RULES)('$what', ({ pattern, allowed, sample }) => {
    expect(sample.match(pattern)).not.toBeNull(); // control: the pattern finds what it is for
    expect(count(pattern)).toEqual(allowed);
  });

  it('a poll made of repeated timeouts', () => {
    expect(
      selfRepeating(
        'const go = useCallback(async () => { await x.post(1); setTimeout(() => void go(), 5); }, []);'
      )
    ).toBe(1);
    expect(selfRepeating('const go = () => { setTimeout(() => other(), 5); };')).toBe(0);
    const found = Object.fromEntries(
      sources
        .filter(({ code }) => code.includes('setTimeout'))
        .map(({ name, code }) => [name, selfRepeating(code)] as const)
        .filter(([, times]) => times > 0)
    );
    expect(found).toEqual({
      // No request: reads the clock, and only on a server with an automatic sign-out.
      'lib/idleSignOut.ts': 1,
      // Retries of a failed read or one save: a fixed number of tries.
      'App.tsx': 1,
      'components/onboarding/steps/TeamPresetPicker.tsx': 1,
      'features/messages/hooks/useNewThreadsBar.ts': 1,
      'features/settings/components/integrations/GmailCountReview.tsx': 1,
      'stores/onboardingStore.ts': 1,
      // After a click on "sync": three reads.
      'features/messages/hooks/useThreadDeleteAndSync.ts': 1,
      // Reads, stopped while idle (or an hour of it, for a reply going out).
      'features/messages/components/messageDetail/useSendingRecheck.ts': 1,
      'features/tickets/components/TicketReplyComposer.tsx': 1,
      // Socket only, and an idle tab watches nothing.
      'features/messages/presence/presenceArbiter.ts': 1,
      'features/messages/presence/usePresenceSummary.ts': 2,
      'features/messages/presence/usePresenceWatch.ts': 1,
    });
  });

  it('the gate is the LAST request interceptor, so it runs first', () => {
    const client = sources.find(({ name }) => name === 'lib/api-client.ts');
    const added = [...(client?.code ?? '').matchAll(/interceptors\.request\.use\(\s*(\w+)/g)];
    expect(added.map(([, name]) => name)).toEqual([
      'applyRequestContext',
      'renewIfExpired',
      'checkFirstWrite',
      'signInAfterSignOut',
      'holdWhileIdle',
    ]);
  });

  it('main.tsx starts the watch before anything that polls', () => {
    const main = sources.find(({ name }) => name === 'main.tsx')?.code ?? '';
    const order = ['startUserIdleWatch();', 'pauseQueriesWhileIdle();', 'startSessionRenewal();'];
    const at = order.map((call) => main.indexOf(call));
    expect(at.every((position) => position > 0)).toBe(true);
    expect([...at].sort((left, right) => left - right)).toEqual(at);
  });
});
