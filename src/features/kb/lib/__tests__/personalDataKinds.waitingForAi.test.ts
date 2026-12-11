import { describe, expect, it } from 'vitest';
import {
  isUnreadableOnly,
  personalDataKindsText,
  personalDataLabel,
  personalDataReasonText,
} from '@/features/kb/lib/personalDataKinds';

describe('waitingForAi is not a kind of personal data', () => {
  it('reads as "could not be checked", with the no-AI advice', () => {
    expect(isUnreadableOnly(['waitingForAi'])).toBe(true);
    expect(personalDataLabel(['waitingForAi'])).toBe('Could not be checked');
    const text = personalDataReasonText(['waitingForAi']);
    expect(text).toContain('no AI is set up in this workspace');
    expect(text).not.toContain('did not answer');
    expect(text).not.toContain('personal details');
  });

  it('is never listed beside real kinds', () => {
    expect(personalDataKindsText(['waitingForAi', 'dateOfBirth'])).toBe('date of birth');
    expect(personalDataLabel(['waitingForAi', 'dateOfBirth'])).toBe('Contains personal data');
  });
});
