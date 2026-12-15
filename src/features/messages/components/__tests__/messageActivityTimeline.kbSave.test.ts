import { describe, it, expect } from 'vitest';
import { auditEntryLabel } from '../messageActivityTimeline';

/**
 * What a KB save did, in the thread's Activity (BE threadKbCaptureForReview.ts `ticket.kb_capture`,
 * messageReplyController.ts `ticket.resolve` kbCapture, kbPromoteController.ts `kb.promote`).
 */
describe('messageActivityTimeline — KB saves', () => {
  it('a resolve whose save runs in the background says so; an inline or plain resolve does not', () => {
    expect(auditEntryLabel('ticket.resolve', { kbCapture: 'queued' })).toBe(
      'Resolved — saving to the knowledge base'
    );
    expect(auditEntryLabel('ticket.resolve', { kbCapture: 'background' })).toBe(
      'Resolved — saving to the knowledge base'
    );
    expect(auditEntryLabel('ticket.resolve', { kbCapture: 'inline' })).toBe('Resolved');
    expect(auditEntryLabel('ticket.resolve', null)).toBe('Resolved');
  });

  it('saved: the count, for approval; and when Odly removed personal data', () => {
    expect(auditEntryLabel('ticket.kb_capture', { outcome: 'saved', entriesSaved: 2 })).toBe(
      'Saved 2 to the knowledge base for approval'
    );
    expect(
      auditEntryLabel('ticket.kb_capture', { outcome: 'saved', entriesSaved: 1, cleanedByOdly: 1 })
    ).toBe('Saved 1 to the knowledge base for approval — personal data removed by Odly');
  });

  it('nothing saved: the most frequent known reason; an unknown or no reason adds nothing', () => {
    const nothing = (skipped: Record<string, number> | undefined) =>
      auditEntryLabel('ticket.kb_capture', { outcome: 'nothing_saved', entriesSaved: 0, skipped });
    expect(nothing({ qa_personal_data: 2, qa_action_done: 1 })).toBe(
      'Nothing saved to the knowledge base: personal data'
    );
    expect(nothing({ qa_not_a_question: 1 })).toBe(
      'Nothing saved to the knowledge base: no question found'
    );
    expect(nothing({ qa_action_done: 3, qa_personal_data: 1 })).toBe(
      'Nothing saved to the knowledge base: an action for one customer'
    );
    expect(nothing({ qa_none_found: 1 })).toBe(
      'Nothing saved to the knowledge base: no question and answer'
    );
    expect(nothing({ qa_kb_full: 1 })).toBe(
      'Nothing saved to the knowledge base: knowledge base full'
    );
    expect(nothing({ qa_error: 4 })).toBe('Nothing saved to the knowledge base');
    expect(nothing(undefined)).toBe('Nothing saved to the knowledge base');
  });

  it('failed, reopened first, and a promote', () => {
    expect(auditEntryLabel('ticket.kb_capture', { outcome: 'failed' })).toBe(
      'Saving to the knowledge base failed'
    );
    expect(auditEntryLabel('ticket.kb_capture', { outcome: 'reopened_before_capture' })).toBe(
      'Not saved: the thread was reopened'
    );
    expect(auditEntryLabel('kb.promote', { knowledgeBaseIds: [1], requested: 1 })).toBe(
      'Promoted to the knowledge base'
    );
  });
});
