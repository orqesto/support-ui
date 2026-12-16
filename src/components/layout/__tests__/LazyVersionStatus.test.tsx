/**
 * The lazy version chip: when its chunk cannot load (and the guarded reload is refused), it renders
 * nothing — the rest of the app stays, never the root error screen.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Component, Suspense, type ReactNode } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { CHUNK_RELOAD_KEY } from '@/lib/lazyWithReload';

const chunk = vi.hoisted(() => ({ fails: true }));
vi.mock('../VersionStatus', () => {
  if (chunk.fails) throw new Error('Failed to fetch dynamically imported module');
  return { VersionStatus: () => <button type="button">v1.0.0</button> };
});

class RootBoundary extends Component<{ children: ReactNode }, { crashed: boolean }> {
  state = { crashed: false };
  static getDerivedStateFromError() {
    return { crashed: true };
  }
  render() {
    return this.state.crashed ? <p>Something went wrong</p> : this.props.children;
  }
}

beforeEach(() => {
  vi.resetModules();
  // Another chunk reloaded the page a moment ago: the guard refuses a second reload.
  window.sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
});

const renderApp = async () => {
  const { LazyVersionStatus } = await import('../LazyVersionStatus');
  render(
    <RootBoundary>
      <main>The app</main>
      <Suspense fallback={null}>
        <LazyVersionStatus />
      </Suspense>
    </RootBoundary>
  );
};

describe('LazyVersionStatus', () => {
  it('a chunk that cannot load: the app still renders, the chip is absent', async () => {
    chunk.fails = true;
    await renderApp();
    // Give the failed import (two tries) time to settle.
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.getByText('The app')).toBeInTheDocument();
    expect(screen.queryByText('Something went wrong')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('control: the chunk loads ⇒ the chip shows', async () => {
    chunk.fails = false;
    await renderApp();
    await waitFor(() => expect(screen.getByRole('button', { name: 'v1.0.0' })).toBeInTheDocument());
    expect(screen.getByText('The app')).toBeInTheDocument();
  });
});
