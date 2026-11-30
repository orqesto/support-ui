/**
 * Platform Defaults → AI team choice (BE 2026-11-30): the switch and the confidence are saved with
 * PATCH /settings/routing, only what changed, the 0..1 range enforced before the request. A
 * backend that predates them: the card says so. The normalizer reads both from the `routing`
 * block and stays silent on an older or malformed one.
 */
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const patches: { url: string; body: unknown }[] = [];
vi.mock('@/lib/api-client', () => ({
  apiClient: {
    patch: (url: string, body: unknown) => {
      patches.push({ url, body });
      return Promise.resolve({ data: { success: true } });
    },
    get: () => Promise.resolve({ data: { success: true, data: {} } }),
  },
}));
vi.mock('@/lib/toast', () => ({
  toast: { failure: () => undefined, success: () => undefined },
}));

const { AiTeamChoiceCard } = await import('../AiTeamChoiceCard');
const { normalizeAiTeamChoice, normalizeRoutingBlock } = await import('@/services/routingSettings');

const wrap = (node: ReactNode) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      {node}
    </QueryClientProvider>
  );

const SETTINGS = {
  // OFF by default (BE 2026-11-30): the state the backend sends until an admin turns it on.
  aiTeamChoiceEnabled: { value: false, source: 'default' as const },
  aiTeamChoiceMinConfidence: { value: 0.7, source: 'default' as const },
};
const confidenceInput = (): HTMLInputElement =>
  screen.getByLabelText('Minimum confidence to move the email');
const saveButton = () => screen.getByRole('button', { name: 'Save AI team choice' });

beforeEach(() => {
  patches.length = 0;
});
afterEach(() => cleanup());

describe('AiTeamChoiceCard', () => {
  it('says "Not saved yet" while a change is unsaved, and not before', () => {
    wrap(<AiTeamChoiceCard settings={SETTINGS} />);
    expect(screen.queryByText('Not saved yet')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('switch', { name: 'AI picks the team' }));
    expect(screen.getByText('Not saved yet')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('switch', { name: 'AI picks the team' }));
    expect(screen.queryByText('Not saved yet')).not.toBeInTheDocument();
  });
  it('shows the current switch and confidence; nothing to save until something changes', () => {
    wrap(<AiTeamChoiceCard settings={SETTINGS} />);
    // OFF renders OFF (a fixture of ON let an `enabled ?? true` mutant pass).
    expect(screen.getByRole('switch', { name: 'AI picks the team' })).toHaveAttribute(
      'aria-checked',
      'false'
    );
    expect(confidenceInput().value).toBe('0.7');
    expect(saveButton()).toHaveAttribute('aria-disabled', 'true');
  });

  it('turning it on sends only the switch', async () => {
    wrap(<AiTeamChoiceCard settings={SETTINGS} />);
    fireEvent.click(screen.getByRole('switch', { name: 'AI picks the team' }));
    fireEvent.click(saveButton());
    await waitFor(() => expect(patches).toHaveLength(1));
    expect(patches[0].url).toMatch(/\/routing$/);
    expect(patches[0].body).toEqual({ aiTeamChoiceEnabled: true });
  });

  it('a new confidence in range sends only the confidence', async () => {
    wrap(<AiTeamChoiceCard settings={SETTINGS} />);
    fireEvent.change(confidenceInput(), { target: { value: '0.85' } });
    fireEvent.click(saveButton());
    await waitFor(() => expect(patches).toHaveLength(1));
    expect(patches[0].body).toEqual({ aiTeamChoiceMinConfidence: 0.85 });
  });

  it('refuses a confidence outside 0..1 before any request', () => {
    wrap(<AiTeamChoiceCard settings={SETTINGS} />);
    fireEvent.change(confidenceInput(), { target: { value: '1.5' } });
    expect(screen.getByText('Use 0 to 1.')).toBeInTheDocument();
    expect(saveButton()).toHaveAttribute('aria-disabled', 'true');
    expect(patches).toHaveLength(0);
  });

  it('switching off and back on, or typing the saved value, leaves nothing to save', () => {
    wrap(<AiTeamChoiceCard settings={SETTINGS} />);
    const toggle = screen.getByRole('switch', { name: 'AI picks the team' });
    fireEvent.click(toggle);
    fireEvent.click(toggle);
    fireEvent.change(confidenceInput(), { target: { value: '0.7' } });
    expect(saveButton()).toHaveAttribute('aria-disabled', 'true');
  });

  it('a switch and a confidence change go in one request', async () => {
    wrap(<AiTeamChoiceCard settings={SETTINGS} />);
    fireEvent.click(screen.getByRole('switch', { name: 'AI picks the team' }));
    fireEvent.change(confidenceInput(), { target: { value: '0.72' } });
    fireEvent.click(saveButton());
    await waitFor(() => expect(patches).toHaveLength(1));
    expect(patches[0].body).toEqual({
      aiTeamChoiceEnabled: true,
      aiTeamChoiceMinConfidence: 0.72,
    });
  });

  it('an older backend: says it arrives with the next release, no form', () => {
    wrap(<AiTeamChoiceCard settings={undefined} />);
    expect(screen.getByText(/arrives? with the next backend release/)).toBeInTheDocument();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save AI team choice' })).toBeNull();
  });
});

describe('normalizeAiTeamChoice', () => {
  it('reads both fields with their sources', () => {
    expect(
      normalizeAiTeamChoice({
        aiTeamChoiceEnabled: { value: false, source: 'db' },
        aiTeamChoiceMinConfidence: { value: 0.6, source: 'db' },
      })
    ).toEqual({
      aiTeamChoiceEnabled: { value: false, source: 'db' },
      aiTeamChoiceMinConfidence: { value: 0.6, source: 'db' },
    });
  });

  it('is undefined for an older backend or a malformed block (never guessed)', () => {
    expect(normalizeAiTeamChoice({})).toBeUndefined();
    expect(normalizeAiTeamChoice(null)).toBeUndefined();
    expect(
      normalizeAiTeamChoice({
        aiTeamChoiceEnabled: { value: 'yes', source: 'db' },
        aiTeamChoiceMinConfidence: { value: 0.6, source: 'db' },
      })
    ).toBeUndefined();
    expect(
      normalizeAiTeamChoice({ aiTeamChoiceEnabled: { value: true, source: 'db' } })
    ).toBeUndefined();
  });

  it('an older backend keeps the other routing parts (control)', () => {
    const block = normalizeRoutingBlock({});
    expect(block.aiTeamChoice).toBeUndefined();
    expect(
      normalizeRoutingBlock({
        aiTeamChoiceEnabled: { value: false, source: 'default' },
        aiTeamChoiceMinConfidence: { value: 0.7, source: 'default' },
      }).aiTeamChoice
    ).toEqual(SETTINGS);
  });
});
