import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * One way to translate: every screen goes through useTranslation, so none can miss the backup
 * (2026-12-03: the reply box, the tickets and the search dialog had none). A backup translation can
 * get a meaning wrong: without `readOnly` TranslateButton keeps it out of the host's text, and only
 * a place whose result is never put in a reply may set `readOnly`.
 */
const SRC = path.resolve(process.cwd(), 'src');
const sources = (readdirSync(SRC, { recursive: true }) as string[]).filter(
  (name) => /\.tsx?$/.test(name) && !/__tests__|\.test\.|^test\//.test(name)
);
const using = (pattern: RegExp): string[] =>
  sources.filter((name) => pattern.test(readFileSync(path.join(SRC, name), 'utf8')));

describe('offline translation is only for reading', () => {
  it('only these take a backup translation themselves, and each shows its warning', () => {
    const hosts = [
      path.join('features', 'messages', 'components', 'MessageGhostBubble.tsx'),
      path.join('features', 'messages', 'components', 'ThreadMessageItem.tsx'),
      path.join('features', 'tickets', 'components', 'TicketDetail.tsx'),
    ];
    expect(using(/<TranslateButton\b(?:(?!\/>)[^])*?\breadOnly\b/).sort()).toEqual(hosts);
    expect(using(/\bofflineWarning\(/).sort()).toEqual([
      path.join('components', 'shared', 'OfflineTranslationDialog.tsx'),
      ...hosts,
    ]);
  });

  it('only the hook calls the translate endpoints', () => {
    expect(using(/api\/translation/)).toEqual([path.join('hooks', 'useTranslation.ts')]);
  });

  it('only the button and the search dialog use the hook, and both keep the backup out of the reply', () => {
    const users = using(/import \{[^}]*\buseTranslation\b[^}]*\} from/).sort();
    expect(users).toEqual([
      path.join('components', 'shared', 'TranslateButton.tsx'),
      path.join('features', 'messages', 'components', 'SimilarMessagesDialog.tsx'),
    ]);
    for (const name of users) expect(using(/offlineMarkOf\(/)).toContain(name);
  });
});
