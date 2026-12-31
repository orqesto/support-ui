import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The rich-text editor starts FOLDED to one line unless told otherwise (`initiallyHidden`, on by
 * default). That is right for a reply box at rest and wrong everywhere else: "View" on a template
 * showed its first line only, and "Edit" on a thread note, a ticket description and a comment
 * opened a one-line preview that had to be pressed once more (found 2026-12-29/30). So every use
 * says which it wants; only the thread's reply box takes the default.
 */
const SRC = path.resolve(process.cwd(), 'src');
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory())
      return name === '__tests__' || name === 'test' ? [] : files(full);
    return /\.tsx$/.test(name) && !/\.test\.tsx$/.test(name) ? [full] : [];
  });

/** The reply box at rest: folded until the agent presses it. */
const FOLDED_AT_REST = ['features/messages/components/MessageComposer.tsx'];

/**
 * Each `<RichTextEditor … />` of a source that does not say how it starts, written over several
 * lines or on one. (A prop holding its own `… />` ends the match early: counted as silent, so
 * the guard fails rather than passes.)
 */
const silentUses = (source: string): number =>
  [...source.matchAll(/<(?:Lazy)?RichTextEditor\b(?![A-Za-z])([^]*?)\/>/g)].filter(
    (use) => !/\binitiallyHidden\b/.test(use[1] ?? '')
  ).length;

describe('a rich-text editor says whether it starts open', () => {
  it('control: the scan sees a use that leaves it out, and one that says it', () => {
    expect(silentUses('<RichTextEditor\n  content={text}\n  minHeight="52px"\n/>')).toBe(1);
    expect(silentUses('<RichTextEditor\n  content={text}\n  initiallyHidden={false}\n/>')).toBe(0);
    // On one line too.
    expect(silentUses('<RichTextEditor content={text} onChange={set} />')).toBe(1);
    expect(silentUses('<LazyRichTextEditor content={text} initiallyHidden={false} />')).toBe(0);
    // Not another component whose name begins the same.
    expect(silentUses('<RichTextEditorToolbar editor={editor} />')).toBe(0);
  });

  it('only the reply box at rest takes the folded default', () => {
    const silent = files(SRC)
      .map((file) => ({
        file: path.relative(SRC, file),
        uses: silentUses(readFileSync(file, 'utf8')),
      }))
      .filter(({ uses }) => uses > 0)
      .map(({ file }) => file);
    expect(silent).toEqual(FOLDED_AT_REST);
  });
});
