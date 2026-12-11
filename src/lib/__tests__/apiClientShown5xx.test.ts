import { describe, it, expect } from 'vitest';
import { handleResponseError } from '../api-client';

const failure = (status: number, data: Record<string, unknown>) => ({
  response: { status, data },
  config: { url: '/api/knowledge-base' },
});

const NOT_RECORDED = 'Not saved: the text could not be checked for personal data. Try again.';
const MASKED = 'A server error occurred. Please try again later.';

/** Round 24: a 5xx whose words are written for the person is shown, every other 5xx masked. */
describe('api-client — 5xx words shown by code', () => {
  it('503 PERSONAL_DATA_CHECK_NOT_RECORDED shows its own words', async () => {
    await expect(
      handleResponseError(
        failure(503, { code: 'PERSONAL_DATA_CHECK_NOT_RECORDED', error: NOT_RECORDED })
      )
    ).rejects.toMatchObject({ status: 503, message: NOT_RECORDED });
  });

  it('CONTROL: another 5xx (or that code without words) stays masked', async () => {
    await expect(
      handleResponseError(failure(503, { code: 'SOMETHING_ELSE', error: 'pg: relation x' }))
    ).rejects.toMatchObject({ message: MASKED });
    await expect(
      handleResponseError(failure(500, { error: 'stack trace here' }))
    ).rejects.toMatchObject({ message: MASKED });
    await expect(
      handleResponseError(
        failure(503, { code: 'PERSONAL_DATA_CHECK_NOT_RECORDED', message: 'internal' })
      )
    ).rejects.toMatchObject({ message: MASKED });
  });
});
