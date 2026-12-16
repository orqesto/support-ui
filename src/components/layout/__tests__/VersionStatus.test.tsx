/**
 * FE and BE are separate repos with their own release counters, so the chip must not read a gap
 * between the two version numbers as "the FE bundle is stale" (FE 1.1.182 next to BE 1.2.3 was a
 * current pair on staging 2026-12-16 and still showed the yellow minor-drift dot).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

const be = vi.hoisted(() => ({
  data: undefined as undefined | { version: string; gitSha: string; buildTime: string },
}));
vi.mock('@/hooks/useBackendVersion', () => ({ useBackendVersion: () => ({ data: be.data }) }));

const { VersionStatus } = await import('../VersionStatus');

beforeEach(() => {
  vi.stubGlobal('__APP_VERSION__', '1.1.182');
  vi.stubGlobal('__GIT_SHA__', 'dev');
  vi.stubGlobal('__BUILD_TIME__', 'unknown');
});

const dot = () => screen.getByRole('button').querySelector('span[aria-hidden]');

describe('VersionStatus', () => {
  it.each(['1.2.3', '2.0.0', '1.1.342'])(
    'BE v%s next to FE v1.1.182: no stale-bundle warning, a green dot',
    (version) => {
      be.data = { version, gitSha: 'dev', buildTime: 'unknown' };
      render(<VersionStatus />);
      const chip = screen.getByRole('button');
      expect(chip.getAttribute('title')).not.toMatch(/drift|stale|refresh/i);
      expect(dot()).toHaveClass('bg-success');
      fireEvent.click(chip);
      const details = screen.getByRole('dialog', { name: 'Version details' });
      expect(details).toHaveTextContent(`v${version}`);
      expect(details).toHaveTextContent('v1.1.182');
      expect(details).not.toHaveTextContent(/stale|refresh/i);
    }
  );

  it('control: no backend answer yet ⇒ grey "Checking…"', () => {
    be.data = undefined;
    render(<VersionStatus />);
    expect(screen.getByRole('button').getAttribute('title')).toMatch(/^Checking…/);
    expect(dot()).toHaveClass('bg-muted-foreground/40');
  });
});
