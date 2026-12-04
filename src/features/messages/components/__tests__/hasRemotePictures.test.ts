import { describe, expect, it } from 'vitest';
import { hasRemotePictures } from '../hasRemotePictures';

describe('a mail that asks for a remote picture', () => {
  it.each([
    '<img src="https://c.example/a.png">',
    `<IMG alt=x SRC = ' http://c.example/a.png'>`,
    '<img alt="a<b" src=//c.example/a.png>',
    '<p style="background:url(https://c.example/a.png)">',
    `<p class=x STYLE = 'background: URL ( "//c.example/a.png")'>`,
    '<p style="a" style="background:url(&quot;https://c.example/a.png&quot;)">',
    '<p style="background:url(&#39; http://c.example/a.png&#39;)">',
  ])('%s', (html) => expect(hasRemotePictures(`<p>Hi</p>${html}<b>x</b>`)).toBe(true));

  it.each([
    '<img src="cid:logo"><a href="https://c.example">x</a>',
    '<p>url(https://c.example/a.png) style=</p>',
    '<p title="url(https://c.example/a.png)" style="color:red">',
    '<p style="color:red">url(https://c.example/a.png)</p>',
    '<p style="background:url(data:image/png;base64,AA//)">',
  ])('not: %s', (html) => expect(hasRemotePictures(html)).toBe(false));

  /** The time of a mail 8 times as long, over the time of the mail: about 8 when linear, 64 when not. */
  const growth = (mail: (size: number) => string): number => {
    const time = (html: string) => {
      let best = Infinity;
      for (let run = 0; run < 3; run += 1) {
        const start = performance.now();
        // Too fast to measure once.
        for (let repeat = 0; repeat < 3; repeat += 1) hasRemotePictures(html);
        best = Math.min(best, performance.now() - start);
      }
      return best;
    };
    const small = mail(1_000);
    const large = mail(8_000);
    time(small);
    return time(large) / time(small);
  };
  it.each<[string, (size: number) => string]>([
    ['many styles in one tag', (size) => `<p${' style='.repeat(size)}>`],
    ['many styles with a picture that is none', (size) => `<p${' style=url('.repeat(size)}>`],
    ['many img without an end', (size) => '<img src='.repeat(size)],
    ['many src in one img', (size) => `<img${' src='.repeat(size)}>`],
    ['spaces after src=', (size) => `<img src=${' '.repeat(size)}x>`],
    ['spaces in url(', (size) => `<p style=url(${' '.repeat(size)}x>`],
    ['many tags that do not end', (size) => '<p '.repeat(size)],
  ])(
    '%s: time grows with the mail, not with its square',
    (_name, mail) => {
      // A pause of the machine can spoil a try, so three are taken.
      const ratios = [0, 1, 2].map(() => growth(mail));
      expect(Math.min(...ratios)).toBeLessThan(24);
    },
    60_000
  );
});
