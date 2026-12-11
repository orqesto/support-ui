/** Platform Defaults -> AI drafts: the signature-image limits (`ai.signature_images`). */
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const puts: { url: string; body: unknown }[] = [];
vi.mock('@/lib/api-client', () => ({
  apiClient: {
    put: (url: string, body: unknown) => {
      puts.push({ url, body });
      return Promise.resolve({ data: { success: true } });
    },
    get: () => new Promise(() => undefined),
  },
}));
vi.mock('@/lib/toast', () => ({ toast: { failure: () => undefined, success: () => undefined } }));

const { AiDraftsCard } = await import('../AiDraftsCard');
const { normalizeDrafts } = await import('@/services/platformSettings.service');

const wrap = (node: ReactNode) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      {node}
    </QueryClientProvider>
  );

const WITH_PIPELINE = {
  kbOnlyDraftMinSimilarity: { value: 0.85, source: 'default' as const, min: 0.7, max: 0.99 },
  suggestionPipelineTimeoutMs: { value: 90_000, source: 'db' as const, min: 30_000, max: 180_000 },
};

beforeEach(() => {
  puts.length = 0;
});
afterEach(cleanup);

describe('AiDraftsCard — signature images (ai.signature_images)', () => {
  const SIGNATURE = {
    repeatConversations: { value: 3, source: 'default' as const, min: 2, max: 20 },
    minInlinePerMail: { value: 3, source: 'default' as const, min: 2, max: 10 },
    maxLogoBytes: { value: 20000, source: 'default' as const, min: 1000, max: 200000 },
    maxSignatureBytes: { value: 100000, source: 'db' as const, min: 20000, max: 500000 },
  };
  const WITH_SIGNATURE = { ...WITH_PIPELINE, signatureImages: SIGNATURE };
  const repeat = () => screen.getByLabelText(/Same image on this many conversations/);
  const saveSignature = () => screen.getByRole('button', { name: 'Save signature images' });

  it('shows the four limits in effect', () => {
    wrap(<AiDraftsCard drafts={WITH_SIGNATURE} />);
    expect(repeat()).toHaveValue(3);
    expect(screen.getByLabelText(/Inline images that make a signature/)).toHaveValue(3);
    expect(screen.getByLabelText(/Largest logo/)).toHaveValue(20000);
    expect(screen.getByLabelText(/Largest Outlook-named signature image/)).toHaveValue(100000);
    expect(saveSignature()).toBeInactive();
  });

  it('saves only the limit that changed, under signatureImages', async () => {
    wrap(<AiDraftsCard drafts={WITH_SIGNATURE} />);
    fireEvent.change(repeat(), { target: { value: '5' } });
    fireEvent.click(saveSignature());
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0]).toEqual({
      url: '/api/admin/platform/settings/drafts',
      body: { signatureImages: { repeatConversations: 5 } },
    });
  });

  it('refuses a value out of bounds and a logo cap above the signature cap', () => {
    wrap(<AiDraftsCard drafts={WITH_SIGNATURE} />);
    fireEvent.change(repeat(), { target: { value: '99' } });
    expect(saveSignature()).toBeInactive();
    fireEvent.change(repeat(), { target: { value: '3' } });
    fireEvent.change(screen.getByLabelText(/Largest logo/), { target: { value: '150000' } });
    expect(saveSignature()).toBeInactive();
    expect(screen.getByText(/not larger than/)).toBeInTheDocument();
  });

  it('says so when the backend lacks the setting', () => {
    wrap(<AiDraftsCard drafts={WITH_PIPELINE} />);
    expect(screen.getByText(/signature image limits arrive/i)).toBeInTheDocument();
  });
});

describe('normalizeDrafts — signatureImages', () => {
  const RAW = {
    kbOnlyDraftMinSimilarity: { value: 0.85, source: 'default', min: 0.7, max: 0.99 },
    suggestionPipelineTimeoutMs: { value: 60_000, source: 'default', min: 30_000, max: 180_000 },
  };
  const FIELD = { value: 3, source: 'default', min: 2, max: 20 };
  const FULL = {
    repeatConversations: FIELD,
    minInlinePerMail: FIELD,
    maxLogoBytes: FIELD,
    maxSignatureBytes: FIELD,
  };
  it('keeps the block when all four are well-formed, drops it otherwise', () => {
    expect(normalizeDrafts({ ...RAW, signatureImages: FULL })?.signatureImages).toEqual(FULL);
    expect(
      normalizeDrafts({ ...RAW, signatureImages: { ...FULL, maxLogoBytes: { value: 3 } } })
        ?.signatureImages
    ).toBeUndefined();
    expect(normalizeDrafts(RAW)?.signatureImages).toBeUndefined();
  });
});
