import { readFileSync } from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';

// Customer pages load public/widget/odly-widget.js with a plain <script src>. The server sends it
// without a charset, and a browser then decodes it in the page's own encoding. On a page that is
// not UTF-8, "You’re" shows as "Youâ€™re". So the file must stay ASCII-only: write a typographic
// character in a string as an escape ('\u2019', '\u2014'), and use plain ASCII in comments.

describe('odly-widget.js encoding', () => {
  it('contains only ASCII characters', () => {
    const source = readFileSync(
      path.resolve(__dirname, '../../public/widget/odly-widget.js'),
      'utf8'
    );
    const offenders = source
      .split('\n')
      .map((text, index) => ({
        lineNo: index + 1,
        chars: [...text].filter((char) => char.charCodeAt(0) > 127),
      }))
      .filter((entry) => entry.chars.length > 0)
      .map((entry) => `line ${entry.lineNo}: ${entry.chars.join('')}`);
    expect(offenders).toEqual([]);
  });
});
