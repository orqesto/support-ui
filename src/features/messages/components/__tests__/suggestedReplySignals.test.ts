import { describe, expect, it } from 'vitest';
import { previewWithParagraphs } from '../MessageGhostBubble';

describe('suggested reply preview keeps paragraphs', () => {
  it('plain text with blank lines', () => {
    expect(previewWithParagraphs('Dear A,\n\nThank you!\n\nBest regards')).toBe(
      'Dear A,\n\nThank you!\n\nBest regards'
    );
  });
  it('html paragraphs and <br>, entities decoded, tags gone', () => {
    expect(previewWithParagraphs('<p>Dear A,</p><p>Thanks &amp; bye<br>The team</p>')).toBe(
      'Dear A,\n\nThanks & bye\nThe team'
    );
  });
});
