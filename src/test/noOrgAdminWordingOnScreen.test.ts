/**
 * The product says "Workspace admin" (settings quick wins, Task 7). This fails on a string a
 * person can read that still says "org admin". One exception, on purpose: the label that is part
 * of STORED group names (`backingGroupName.ts`), which must keep reading as it did.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { backingGroupName } from '@/components/console/backingGroupName';

const ALLOWED = new Set(['src/components/console/backingGroupName.ts']);

/** "org admin" inside a quoted string or between JSX tags, not in a comment line. */
const ON_SCREEN =
  /(['"`][^'"`\n]*\borg[- ]admins?\b[^'"`\n]*['"`])|(>[^<{\n]*\borg[- ]admins?\b)|(^\s*[^/*\s{][^<{\n]*\borg[- ]admins?\b[^<{\n]*$)/i;
const COMMENT = /^\s*(\/\/|\/\*|\*)/;

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory())
      return name === '__tests__' || name === 'test' ? [] : sourceFiles(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });

const hits = (text: string): string[] =>
  text
    .split('\n')
    // A trailing `// comment` is not on screen (a URL's `://` is kept).
    .map((line) => line.replace(/(^|[^:])\/\/.*$/, '$1'))
    .filter((line) => !COMMENT.test(line) && ON_SCREEN.test(line));

describe('no "org admin" wording on screen', () => {
  it('the pattern finds a quoted string and JSX text, and skips comments and identifiers', () => {
    expect(hits("const text = 'Grant org admin';")).toHaveLength(1);
    expect(hits('<strong>All teams</strong> — org admins are linked')).toHaveLength(1);
    expect(hits('  will gain org-admin rights in the selected workspaces.')).toHaveLength(1);
    // CONTROLS
    expect(hits('  // an org admin can do this')).toHaveLength(0);
    expect(hits('const can = isAdmin ?? other; // Org admin can edit')).toHaveLength(0);
    expect(hits("role === 'org_admin' ? one : two")).toHaveLength(0);
    expect(hits("const text = 'Grant workspace admin';")).toHaveLength(0);
  });

  it('no source file shows it', () => {
    const found = sourceFiles('src')
      .filter((path) => !ALLOWED.has(path))
      .flatMap((path) => hits(readFileSync(path, 'utf8')).map((line) => `${path}: ${line.trim()}`));
    expect(found).toEqual([]);
  });

  it('the stored group name keeps its old wording', () => {
    expect(backingGroupName('SSO - Support', 'org_admin')).toBe('SSO - Support — Org admin');
  });
});
