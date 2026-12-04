/** main.tsx mounts the one reader of the server's HIPAA mode. */
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { useHipaaModeStore } from '@/stores/hipaaModeStore';

const mounted = vi.hoisted(() => ({ element: null as ReactNode }));
vi.mock('react-dom/client', async (original) => ({
  ...(await original<object>()),
  createRoot: () => ({
    render: (element: ReactNode) => {
      mounted.element = element;
    },
  }),
}));
vi.mock('@/App.tsx', () => ({ default: () => null }));
vi.mock('@/contexts/ThemeContext', () => ({ ThemeProvider: () => null }));
vi.mock('@/lib/sessionRenewal', () => ({ startSessionRenewal: () => undefined }));
vi.mock('@/lib/api-client', () => ({
  apiClient: { get: () => Promise.resolve({ data: { deployment: { hipaaMode: true } } }) },
}));

it('reads the mode at start', async () => {
  document.body.innerHTML = '<div id="root"></div>';
  await import('@/main');
  // createRoot only handed the element over; it is rendered here.
  expect(mounted.element).not.toBeNull();
  render(mounted.element);
  await waitFor(() => expect(useHipaaModeStore.getState().hipaaMode).toBe(true));
});
