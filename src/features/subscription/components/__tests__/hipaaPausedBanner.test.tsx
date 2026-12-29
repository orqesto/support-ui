import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useHipaaModeStore } from '@/stores/hipaaModeStore';
import { AiPausedBanner } from '../AiPausedBanner';

const show = (element: ReactElement) => render(<MemoryRouter>{element}</MemoryRouter>);

afterEach(() => {
  useHipaaModeStore.setState({ hipaaMode: false, settled: false });
  vi.restoreAllMocks();
});
describe.each([true, false])('HIPAA mode %s', (on) => {
  beforeEach(() => useHipaaModeStore.setState({ hipaaMode: on, settled: true }));
  it('AI paused banner', () => {
    const ai = { paused: true, reason: 'free_allowance_used', message: 'Used up' } as never;
    show(<AiPausedBanner ai={ai} isAdmin />);
    expect(screen.queryByTestId('ai-paused-banner') === null).toBe(on);
  });
});
