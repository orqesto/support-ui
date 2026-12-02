/**
 * An AI call the provider did not answer in time comes back 504 `AI_TIMEOUT` (enhance-ticket,
 * compose reply / polish, ticket update, translation). Every AI action says it in one fixed
 * sentence, admins and agents alike; an older backend's generic 500 is not an AI refusal and
 * keeps each caller's own handling.
 */
import { describe, it, expect } from 'vitest';
import { apiError } from '@/test/apiError';
import { AI_TIMEOUT_TEXT, aiRefusalText } from '../starterAllowance';

const TIMEOUT_BODY = {
  success: false,
  error: 'The AI took too long to answer. Try again in a moment.',
  code: 'AI_TIMEOUT',
};

describe('aiRefusalText — AI_TIMEOUT', () => {
  it('reads the timeout sentence, for an admin and an agent alike', async () => {
    const err = await apiError(504, TIMEOUT_BODY);
    expect(aiRefusalText(err, true)).toBe(AI_TIMEOUT_TEXT);
    expect(aiRefusalText(err, false)).toBe(AI_TIMEOUT_TEXT);
    expect(AI_TIMEOUT_TEXT).toBe('The AI took too long to answer. Try again in a moment.');
  });

  it('the sentence is ours, not whatever the server sends', async () => {
    const err = await apiError(504, { ...TIMEOUT_BODY, error: 'upstream: deadline exceeded' });
    expect(aiRefusalText(err, true)).toBe(AI_TIMEOUT_TEXT);
  });

  it("CONTROL: an older backend's generic 500 is not an AI refusal (undefined: callers keep theirs)", async () => {
    expect(
      aiRefusalText(await apiError(500, { success: false, error: 'Internal error' }), true)
    ).toBeUndefined();
    expect(
      aiRefusalText(await apiError(504, { success: false, error: 'Gateway timeout' }), false)
    ).toBeUndefined();
  });
});
