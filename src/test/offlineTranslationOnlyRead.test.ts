import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * `readOnly` on TranslateButton lets a text the AI declined come back from the offline translator,
 * which can get a meaning wrong. Only a place whose result is never put in a reply may set it.
 */
const SRC = path.resolve(process.cwd(), 'src');
const sources = (readdirSync(SRC, { recursive: true }) as string[]).filter(
  (name) => /\.tsx?$/.test(name) && !/__tests__|\.test\.|^test\//.test(name)
);
const using = (pattern: RegExp): string[] =>
  sources.filter((name) => pattern.test(readFileSync(path.join(SRC, name), 'utf8')));

describe('offline translation is only for reading', () => {
  it('only the draft bubble asks for it', () => {
    expect(using(/<TranslateButton\b(?:(?!\/>)[^])*?\breadOnly\b/)).toEqual([
      path.join('features', 'messages', 'components', 'MessageGhostBubble.tsx'),
    ]);
  });

  it('only the button and the hook name the purpose', () => {
    expect(using(/purpose\??: 'read'|translateText\([^)]*'read'/).sort()).toEqual([
      path.join('components', 'shared', 'TranslateButton.tsx'),
      path.join('hooks', 'useTranslation.ts'),
    ]);
  });
});
