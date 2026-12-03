import { renderHook, act } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const post = vi.fn<(...args: unknown[]) => Promise<unknown>>();
vi.mock('@/lib/api-client', () => ({
  apiClient: { post: (...args: unknown[]) => post(...args) },
}));
const { useTranslation } = await import('../useTranslation');

describe('useTranslation', () => {
  it('every text and ticket asks for the backup too: the screens show it only to read', async () => {
    post.mockResolvedValue({ data: { data: {} } });
    const { result } = renderHook(() => useTranslation());
    await act(() => result.current.translateText('Hola', 'en'));
    await act(() => result.current.translateTicket(4, 'en'));
    expect(post.mock.calls.map((call) => call[1])).toEqual([
      { text: 'Hola', targetLanguage: 'en', purpose: 'read' },
      { targetLanguage: 'en', purpose: 'read' },
    ]);
  });
});
