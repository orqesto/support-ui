import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

const composeReply = vi.fn<(...args: unknown[]) => Promise<unknown>>();
vi.mock('@/services/message.service', () => ({
  messageService: { composeReply: (...args: unknown[]) => composeReply(...args) },
}));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), info: vi.fn() } }));
vi.mock('@/hooks/useAiConfigured', () => ({
  useAiConfigured: () => ({ aiConfigured: true, isLoading: false }),
}));
vi.mock('@/features/settings/hooks/useAiDraftsOff', () => ({
  useAiDraftsOff: () => ({ off: false, resolved: true }),
  useRefreshAiDrafts: () => vi.fn(),
}));

import { ComposerAiActions } from '@/features/messages/components/ComposerAiActions';

afterEach(cleanup);

it.each([
  ['HIPAA_MODE_BLOCKED', /^Off in HIPAA mode$/],
  // CONTROL: any other 403 keeps its line.
  [undefined, /^No AI provider is connected/],
])('a refused draft (403 %s) says why and leaves the text alone', async (code, line) => {
  const setComposer = vi.fn();
  composeReply.mockRejectedValue(
    Object.assign(new Error('x'), { status: 403, data: { error: 'Off in HIPAA mode', code } })
  );
  render(
    <ComposerAiActions
      messageId={42}
      composer="<p>mine</p>"
      setComposer={setComposer}
      onApplied={vi.fn()}
      onBusyChange={vi.fn()}
    />
  );
  fireEvent.click(screen.getByRole('button', { name: /AI draft/ }));
  expect((await screen.findByRole('alert')).textContent).toMatch(line);
  expect(setComposer).not.toHaveBeenCalled();
});
