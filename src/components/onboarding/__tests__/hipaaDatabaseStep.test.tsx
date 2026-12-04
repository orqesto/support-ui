import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { useHipaaModeStore } from '@/stores/hipaaModeStore';
import { DatabaseStep } from '../steps/DatabaseStep';

afterEach(() => useHipaaModeStore.setState({ hipaaMode: false, settled: false }));

it.each([true, false])('onboarding: own database, HIPAA mode %s', (on) => {
  useHipaaModeStore.setState({ hipaaMode: on, settled: true });
  render(<DatabaseStep value={undefined} onChoose={vi.fn()} managedAllowed current={null} />);
  expect(screen.queryAllByText(/Off in HIPAA mode/).length > 0).toBe(on);
});
describe('control', () => {
  it('the step shows both choices', () => {
    render(<DatabaseStep value={undefined} onChoose={vi.fn()} managedAllowed current={null} />);
    expect(screen.getAllByRole('button').length).toBeGreaterThan(1);
  });
});
