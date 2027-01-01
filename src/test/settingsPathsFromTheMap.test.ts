import { execFileSync } from 'child_process';
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { SETTINGS_TABS_INFO, settingsPath, settingsPathText } from '@/lib/settingsMap';

/**
 * A text that tells someone where to go in Settings is built from the Settings map
 * (`settingsPathText('rules', 'spam')`), never typed out. Typed-out paths drifted: by 2026-12-30
 * they used two separators and named places that did not exist ("Settings › Channels",
 * "Settings → Connected Services"), and every move of a section would have left more behind.
 *
 * The check: in shipped code (not tests, not comments) no string spells "Settings" followed by a
 * path separator. Fix: use `settingsPathText(tab, section)` from `@/lib/settingsMap`.
 */

/** Not paths in Odly's Settings: another product's menu, or an audit action's label. */
const ALLOWED = [
  'Safari → Settings → Websites', // the browser's own menu
  'App Settings → Basic', // Meta's developer console
  /label: 'Settings → [A-Z][A-Za-z ]+'/, // audit log action names ("Settings → Update")
];

const SPELLED_PATH = /Settings\s*(›|→|>|&gt;|&rarr;)\s*[A-Z]/;

const stripComments = (source: string) =>
  source
    .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');

const shipped = () =>
  execFileSync('git', ['ls-files', 'src'], { encoding: 'utf8' })
    .split('\n')
    .filter((file) => /\.(ts|tsx)$/.test(file))
    .filter((file) => !/(__tests__|__mocks__|\.test\.|\/test\/)/.test(file))
    .filter((file) => file !== 'src/lib/settingsMap.ts');

const isAllowed = (line: string) =>
  ALLOWED.some((entry) => (typeof entry === 'string' ? line.includes(entry) : entry.test(line)));

describe('texts that name a place in Settings', () => {
  it('are built from the Settings map, not typed out', () => {
    const found: string[] = [];
    for (const file of shipped()) {
      const lines = stripComments(readFileSync(file, 'utf8')).split('\n');
      lines.forEach((line, index) => {
        if (SPELLED_PATH.test(line) && !isAllowed(line)) {
          found.push(`${file}:${index + 1}: ${line.trim().slice(0, 120)}`);
        }
      });
    }
    expect(found).toEqual([]);
  });

  it('CONTROL: the check sees a typed-out path and skips a comment and an allowed line', () => {
    expect(SPELLED_PATH.test('Open Settings › Rules to change it')).toBe(true);
    expect(SPELLED_PATH.test('in Settings → AI → Automatic replies')).toBe(true);
    expect(SPELLED_PATH.test(stripComments('// moved to Settings › Rules'))).toBe(false);
    expect(SPELLED_PATH.test(stripComments('/* see Settings › Rules */ const a = 1;'))).toBe(false);
    expect(isAllowed('Open Safari → Settings → Websites → Pop-up Windows')).toBe(true);
    expect(isAllowed('Open Settings › Rules')).toBe(false);
  });

  it('writes a path and an address for every tab and section', () => {
    expect(settingsPathText('rules')).toBe('Settings › Rules');
    expect(settingsPath('rules')).toBe('/settings#rules');
    for (const tab of SETTINGS_TABS_INFO) {
      for (const section of tab.sections) {
        expect(settingsPathText(tab.id, section.id)).toBe(
          `Settings › ${tab.label} › ${section.label}`
        );
        expect(settingsPath(tab.id, section.id)).toBe(`/settings#${tab.id}/${section.id}`);
      }
    }
    expect(() => settingsPathText('rules', 'auto-reply')).toThrow('No Settings section');
  });
});
