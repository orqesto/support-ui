import { renderHook, act } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const post = vi.fn<(...args: unknown[]) => Promise<unknown>>();
vi.mock('@/lib/api-client', () => ({
  apiClient: { post: (...args: unknown[]) => post(...args) },
}));
const { useTranslation } = await import('../useTranslation');

describe('useTranslation.translateText', () => {
  it('says "read" only when asked to', async () => {
    post.mockResolvedValue({ data: { data: {} } });
    const { result } = renderHook(() => useTranslation());
    await act(() => result.current.translateText('Hola', 'en'));
    await act(() => result.current.translateText('Hola', 'en', 'read'));
    expect(post.mock.calls.map((call) => call[1])).toEqual([
      { text: 'Hola', targetLanguage: 'en' },
      { text: 'Hola', targetLanguage: 'en', purpose: 'read' },
    ]);
  });
});
