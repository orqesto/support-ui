/**
 * HIPAA mode: does this mail ask for a picture from another server? Only for the note that says
 * such pictures are not shown; the cleaner is what blocks them. The mail may be hostile, so every
 * pattern here reads each character a fixed number of times.
 */
export const hasRemotePictures = (html: string): boolean =>
  (html.match(/<img\b[^>]*/gi) ?? []).some((tag) =>
    /\bsrc\s*=\s*(?:["']\s*)?(?:https?:)?\/\//i.test(tag)
  ) ||
  (html.match(/<[^<>]*/g) ?? []).some((tag) => {
    const style = tag.search(/\sstyle\s*=/i);
    return (
      style !== -1 &&
      /url\s*\(\s*(?:(?:["']|&quot;|&#39;)\s*)?(?:https?:)?\/\//i.test(tag.slice(style))
    );
  });
