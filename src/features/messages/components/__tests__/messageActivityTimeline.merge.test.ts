import { describe, it, expect } from 'vitest';
import { activityKindOf, auditEntryLabel, buildTimeline } from '../messageActivityTimeline';
import type { MessageActivityEntry } from '@/services/message.service';

/**
 * A merge and its undo, in the thread's Activity (BE conversationMerge.ts
 * `message.thread_bridge_merged` on the absorbed thread, details `mergedIntoConversationId` +
 * `matchedBy`; manualMergeService.ts `message.thread_unmerged` on the restored thread, details
 * `unmergedFromConversationId`, `mergedAt`, `movedEvents`, written with the agent's userId).
 */
describe('messageActivityTimeline — merges', () => {
  const merged = (matchedBy?: unknown) =>
    auditEntryLabel('message.thread_bridge_merged', {
      mergedIntoConversationId: 42,
      ...(matchedBy === undefined ? {} : { matchedBy }),
    });

  it('an agent merge says an agent did it', () => {
    expect(merged('manual-merge')).toBe('Merged into another ticket by an agent');
    expect(merged('manual-reprocess')).toBe(
      'Merged into another ticket when an agent reprocessed it'
    );
  });

  it('an automatic merge says why, in plain words', () => {
    expect(merged('gmail-thread-override')).toBe(
      'Merged automatically into another ticket — Gmail filed our reply as a new thread'
    );
    expect(merged('mailbox-copy')).toBe(
      'Merged automatically into another ticket — the same email reached two team mailboxes'
    );
    expect(merged('imported-adopt')).toBe(
      'Merged automatically into another ticket — an imported email joined the live ticket'
    );
    expect(merged('zendesk-same-client')).toBe(
      'Merged automatically into another ticket — imported emails of one ticket were on several threads'
    );
  });

  it('a bridge, a sweep, an unknown or a missing reason: the plain automatic label, never the raw code', () => {
    for (const reason of ['reverse-bridge', 'active-thread-split', 'unspecified', 'new-code', 7]) {
      expect(merged(reason)).toBe('Merged automatically into another ticket — same conversation');
    }
    expect(merged()).toBe('Merged automatically into another ticket — same conversation');
    expect(auditEntryLabel('message.thread_bridge_merged', null)).toBe(
      'Merged automatically into another ticket — same conversation'
    );
  });

  it('an undone merge: how many emails came back, and the merge date when known', () => {
    expect(
      auditEntryLabel('message.thread_unmerged', {
        unmergedFromConversationId: 42,
        matchedBy: 'manual-merge',
        mergedBy: 'user:7',
        mergedAt: '2026-12-01T10:00:00.000Z',
        movedEvents: 3,
      })
    ).toMatch(/^Merge undone — 3 emails moved back to this ticket \(merged .+\)$/);
    expect(auditEntryLabel('message.thread_unmerged', { movedEvents: 1 })).toBe(
      'Merge undone — 1 email moved back to this ticket'
    );
    // Never "user:7" — that is an id, not a name; the row's own actor is the agent who undid it.
    expect(
      auditEntryLabel('message.thread_unmerged', { mergedBy: 'user:7', movedEvents: 0 })
    ).toBe('Merge undone — this ticket is on its own again');
    expect(auditEntryLabel('message.thread_unmerged', null)).toBe(
      'Merge undone — this ticket is on its own again'
    );
  });

  it('both are neither mail in nor out, and the undo row names the agent who undid it', () => {
    expect(activityKindOf('message.thread_bridge_merged')).toBe('other');
    expect(activityKindOf('message.thread_unmerged')).toBe('other');
    const entry: MessageActivityEntry = {
      id: 1,
      action: 'message.thread_unmerged',
      details: { movedEvents: 2 },
      createdAt: '2026-12-02T10:00:00.000Z',
      userId: 7,
      userEmail: 'agent@example.com',
    };
    expect(buildTimeline([entry], [], [])).toEqual([
      {
        label: 'Merge undone — 2 emails moved back to this ticket',
        time: entry.createdAt,
        who: 'agent@example.com',
        kind: 'other',
      },
    ]);
  });
});
