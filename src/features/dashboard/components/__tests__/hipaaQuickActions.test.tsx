import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useHipaaModeStore } from '@/stores/hipaaModeStore';
import { DashboardQuickActions } from '../DashboardQuickActions';

const show = (element: ReactElement) => render(<MemoryRouter>{element}</MemoryRouter>);

afterEach(() => {
  useHipaaModeStore.setState({ hipaaMode: false, settled: false });
  vi.restoreAllMocks();
});
describe.each([true, false])('HIPAA mode %s', (on) => {
  beforeEach(() => useHipaaModeStore.setState({ hipaaMode: on, settled: true }));
  it('dashboard Telegram button', () => {
    show(
      <DashboardQuickActions
        hasMessageSources
        hasEmailIntegrations
        hasTelegramIntegrations
        isProcessing={false}
        processingStatus="idle"
        processingStage={undefined}
        ingesting={null}
        noNewMessagesInfo={{ show: false, type: null }}
        onIngest={vi.fn()}
      />
    );
    const telegram = screen.getByRole('button', { name: /Telegram/ });
    expect(
      telegram.hasAttribute('disabled') || telegram.getAttribute('aria-disabled') === 'true'
    ).toBe(on);
  });
});
