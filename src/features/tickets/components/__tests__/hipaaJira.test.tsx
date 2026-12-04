import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useHipaaModeStore } from '@/stores/hipaaModeStore';
import { JiraKey, JiraSection } from '../ticketDetailParts';

const show = (element: ReactElement) => render(<MemoryRouter>{element}</MemoryRouter>);

afterEach(() => {
  useHipaaModeStore.setState({ hipaaMode: false, settled: false });
  vi.restoreAllMocks();
});
describe.each([true, false])('HIPAA mode %s', (on) => {
  beforeEach(() => useHipaaModeStore.setState({ hipaaMode: on, settled: true }));
  it('Jira on a ticket', () => {
    const linked = { externalId: 'DEMO-1', externalUrl: 'https://jira.example/DEMO-1' } as never;
    show(<JiraKey ticket={linked} />);
    expect(screen.getByText('DEMO-1')).toBeInTheDocument();
    expect(screen.queryAllByRole('link').length).toBe(on ? 0 : 1);
    show(<JiraSection ticket={{ externalId: null } as never} onPushToJira={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Push to Jira' }) === null).toBe(on);
  });
});
