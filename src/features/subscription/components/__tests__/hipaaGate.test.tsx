import { afterEach, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useHipaaModeStore } from '@/stores/hipaaModeStore';
import { useSubscriptionGateStore } from '@/stores/subscriptionGateStore';
import { SubscriptionGateOverlay } from '../SubscriptionGateOverlay';

afterEach(() => {
  useHipaaModeStore.setState({ hipaaMode: false, settled: false });
  useSubscriptionGateStore.setState({ gated: false });
});

describe.each([true, false])('billing lock screen, HIPAA mode %s', (on) => {
  it('covers the app only when the mode is off', () => {
    useHipaaModeStore.setState({ hipaaMode: on, settled: true });
    useSubscriptionGateStore.setState({ gated: true, message: 'Ended' });
    render(
      <MemoryRouter>
        <SubscriptionGateOverlay />
      </MemoryRouter>
    );
    expect(screen.queryByRole('alertdialog') === null).toBe(on);
  });
});
