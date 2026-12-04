import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { DashboardSystemStatus } from '../DashboardSystemStatus';

afterEach(cleanup);

describe('a service the server did not check', () => {
  it('reads "Idle (not checked)": neither connected nor failed', () => {
    const idle = { status: 'idle', message: 'not checked while idle' };
    render(
      <DashboardSystemStatus
        health={{ services: { database: idle, email: idle, telegram: idle, ai: idle } }}
        isWebSocketConnected
      />
    );
    expect(screen.getAllByText('Idle (not checked)')).toHaveLength(4);
    expect(screen.queryByText(/Error|Inactive/)).toBeNull();
  });
});
