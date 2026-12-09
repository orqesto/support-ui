/**
 * Saving the Managed AI defaults changes the platform model; the comment condition card shows it,
 * so the save must refresh the card's state without a reload.
 */
import { vi, describe, it, expect, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

let platformModel = 'old-model';
vi.mock('@/lib/api-client', () => ({
  apiClient: {
    get: () =>
      Promise.resolve({
        data: {
          data: {
            trusted: [],
            runs: [],
            platformModel: { provider: 'openai', model: platformModel },
            fixtureSize: 120,
          },
        },
      }),
    patch: () => {
      platformModel = 'new-model';
      return Promise.resolve({ data: { success: true } });
    },
  },
}));

const { useUpdatePlatformAi } = await import('../usePlatformSettings');
const { CommentConditionGateCard } = await import(
  '@/components/console/platformDefaults/CommentConditionGateCard'
);

const Save = () => {
  const save = useUpdatePlatformAi();
  return <button onClick={() => save.mutate({})}>save ai</button>;
};

afterEach(() => cleanup());

describe('saving the AI defaults', () => {
  it('updates the comment condition card platform model without a reload', async () => {
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <Save />
        <CommentConditionGateCard />
      </QueryClientProvider>
    );
    expect(await screen.findByText('Platform model: openai / old-model')).toBeInTheDocument();
    fireEvent.click(screen.getByText('save ai'));
    expect(await screen.findByText('Platform model: openai / new-model')).toBeInTheDocument();
  });
});
