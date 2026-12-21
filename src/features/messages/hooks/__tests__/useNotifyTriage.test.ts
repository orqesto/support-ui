/**
 * The in-app note for new spam uses the words of its notification setting ("Spam arrived"), with
 * no dash (label rules 2026-12-21). It shows only when the person turned it on, and only for a
 * rise in the count.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { NOTIFY_TRIAGE_KEY } from '../../components/messagesPage/messagesPageConstants';

const toastInfo = vi.hoisted(() => vi.fn());
vi.mock('@/lib/toast', () => ({ toast: { info: toastInfo } }));

const { useNotifyTriage } = await import('../useNotifyTriage');

type Counts = Parameters<typeof useNotifyTriage>[0];
const counts = (spam: number) => ({ spam_arrival: spam }) as unknown as Counts;

beforeEach(() => {
  toastInfo.mockReset();
  localStorage.clear();
});

describe('useNotifyTriage', () => {
  it('says "Spam arrived. Check it in Triage." when the spam count rises', () => {
    localStorage.setItem(NOTIFY_TRIAGE_KEY, '1');
    const { rerender } = renderHook(({ value }) => useNotifyTriage(counts(value)), {
      initialProps: { value: 2 },
    });
    expect(toastInfo).not.toHaveBeenCalled();
    rerender({ value: 3 });
    expect(toastInfo).toHaveBeenCalledWith('Spam arrived. Check it in Triage.');
  });

  it('control: says nothing while the note is off', () => {
    const { rerender } = renderHook(({ value }) => useNotifyTriage(counts(value)), {
      initialProps: { value: 2 },
    });
    rerender({ value: 3 });
    expect(toastInfo).not.toHaveBeenCalled();
  });
});
