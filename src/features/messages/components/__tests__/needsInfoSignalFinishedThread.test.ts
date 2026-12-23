/**
 * "Needs info" is no card signal any more (thread signals design 2026-12-22 §3.3: the owner did
 * not keep it). The analysis flag stays in the thread's AI tab; the card shows it on no thread.
 */
import { describe, expect, it } from 'vitest';
import { getRiskSignals } from '../inboxCardHelpers';
import type { Message } from '@/types';

const thread = (status: string): Message =>
  ({
    id: 1,
    status,
    metadata: { analysis: { needsMoreInfo: true } },
  }) as unknown as Message;
const keys = (status: string) => getRiskSignals(thread(status)).map((signal) => signal.key);

describe('"Needs info" on the thread card', () => {
  it.each(['open', 'in_progress', 'pending', 'on_hold', 'resolved', 'closed'])(
    'a %s thread flagged as needing more information shows no Needs info signal',
    (status) => {
      expect(keys(status)).not.toContain('needs-info');
    }
  );

  it('CONTROL: the same row with a served contradiction does show that signal', () => {
    const row = { ...thread('open'), contradiction: true } as Message;
    expect(getRiskSignals(row).map((signal) => signal.key)).toEqual(['contradiction']);
  });
});
