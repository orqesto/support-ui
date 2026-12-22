import { describe, expect, it, vi } from 'vitest';

/**
 * The thread signals are read ONCE, in the service, so no surface sees a malformed value. A value
 * outside its set reads as absent (an older backend: no chip), never as a signal: a truthy junk
 * `draftWithdrawn` would otherwise hide a live draft, and a junk `nextStep` would draw a chip
 * with no label. A valid null (nothing for us now) is kept as null.
 */
const get = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api-client', () => ({ apiClient: { get } }));

const { messageService } = await import('../message.service');
const { readThreadsBody } = await import('../message/threadsReading');

const JUNK = {
  nextStep: 'escalate',
  warning: 'phishing',
  autoHandledAt: 42,
  autoReplyMadeBy: 'robot',
  draftMadeBy: true,
  draftWithdrawn: { reason: 'forgotten', at: '2026-12-22T10:00:00Z' },
  contradiction: 'yes',
  lead: 1,
};

const VALID = {
  nextStep: 'customer_waits',
  warning: null,
  autoHandledAt: '2026-12-22T09:00:00Z',
  autoReplyMadeBy: 'keyword_rule',
  draftMadeBy: null,
  draftWithdrawn: { reason: 'rule_off', at: '2026-12-22T10:00:00Z' },
  contradiction: false,
  lead: true,
};

const SIGNAL_KEYS = Object.keys(JUNK);

const signalsOf = (row: Record<string, unknown> | null | undefined) =>
  Object.fromEntries(
    SIGNAL_KEYS.filter((key) => row && key in row).map((key) => [key, row?.[key]])
  );

const page = (latest: Record<string, unknown>) =>
  readThreadsBody(
    {
      data: [
        {
          threadId: 't1',
          latestMessage: { id: 1, ...latest },
          latestIncomingMessage: { id: 2, ...latest },
        },
      ],
    } as never,
    false
  ).data[0] as unknown as {
    latestMessage: Record<string, unknown>;
    latestIncomingMessage: Record<string, unknown>;
  };

describe('thread signals are normalised in the service', () => {
  it('thread list: junk reads as absent on both messages of a row', () => {
    const row = page(JUNK);
    expect(signalsOf(row.latestMessage)).toEqual({});
    expect(signalsOf(row.latestIncomingMessage)).toEqual({});
  });

  it('thread list: valid values and a valid null are kept', () => {
    const row = page(VALID);
    expect(signalsOf(row.latestMessage)).toEqual(VALID);
    expect(signalsOf(row.latestIncomingMessage)).toEqual(VALID);
  });

  it('thread list: a withdrawn draft without a time, or a bare truthy value, is absent', () => {
    expect(signalsOf(page({ draftWithdrawn: { reason: 'answered' } }).latestMessage)).toEqual({});
    expect(signalsOf(page({ draftWithdrawn: 'yes' }).latestMessage)).toEqual({});
  });

  it('thread list: an older backend (no keys) stays without keys, a null latest stays null', () => {
    expect(signalsOf(page({ subject: 'Hi' }).latestMessage)).toEqual({});
    const body = readThreadsBody(
      { data: [{ threadId: 't2', latestMessage: null, latestIncomingMessage: null }] } as never,
      false
    ).data[0] as unknown as { latestMessage: unknown; latestIncomingMessage: unknown };
    expect(body.latestMessage).toBeNull();
    expect(body.latestIncomingMessage).toBeNull();
  });

  it('thread detail: junk reads as absent, valid values are kept', async () => {
    get.mockResolvedValueOnce({ data: { success: true, data: { id: 9, ...JUNK } } });
    expect(signalsOf((await messageService.getById(9)).data as never)).toEqual({});
    get.mockResolvedValueOnce({ data: { success: true, data: { id: 9, ...VALID } } });
    expect(signalsOf((await messageService.getById(9)).data as never)).toEqual(VALID);
  });
});
