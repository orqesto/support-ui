/** HIPAA mode: a reply on a blocked channel is stopped before it is written; notes and mail stay. */
import { renderDetail, svc, event } from '../../__tests__/md4.mobile.utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import type { Message } from '@/types';
import { useHipaaModeStore } from '@/stores/hipaaModeStore';

beforeEach(() => {
  window.localStorage.clear();
  svc.message.getThreadMessages = vi.fn().mockResolvedValue({ data: [event({ id: 900 })] });
  svc.message.reply = vi.fn().mockResolvedValue({ success: true });
});
afterEach(() => useHipaaModeStore.setState({ hipaaMode: false, settled: false }));

const open = async (channel: string, on: boolean) => {
  useHipaaModeStore.setState({ hipaaMode: on, settled: true });
  renderDetail({ channel } as Partial<Message>);
  await waitFor(() => expect(svc.message.getThreadMessages).toHaveBeenCalled());
};

describe('reply box', () => {
  it.each(['slack', 'telegram', 'whatsapp'])('on: %s says it is off', async (channel) => {
    await open(channel, true);
    expect((await screen.findAllByText('Off in HIPAA mode')).length).toBeGreaterThan(0);
  });
  it('on: a mail reply is not stopped', async () => {
    await open('email', true);
    expect(screen.queryByText('Off in HIPAA mode')).toBeNull();
  });
  it('off: a Slack reply is not stopped', async () => {
    await open('slack', false);
    expect(screen.queryByText('Off in HIPAA mode')).toBeNull();
  });
  it('on: a 403 reply keeps the typed text and shows the clear message', async () => {
    svc.message.reply = vi.fn().mockRejectedValue(
      Object.assign(new Error('Off in HIPAA mode'), {
        status: 403,
        data: { message: 'Off in HIPAA mode', code: 'HIPAA_MODE_BLOCKED' },
      })
    );
    await open('email', false);
    const box = screen.getByTestId('rich-text-editor');
    fireEvent.change(box, { target: { value: '<p>Keep me</p>' } });
    fireEvent.click(screen.getByRole('button', { name: /^SEND/ }));
    await waitFor(() => expect(svc.message.reply).toHaveBeenCalled());
    expect((await screen.findAllByText(/Off in HIPAA mode/)).length).toBeGreaterThan(0);
    expect(screen.getByTestId('rich-text-editor')).toHaveValue('<p>Keep me</p>');
  });
});

describe('WhatsApp template button', () => {
  it.each([true, false])('mode %s', async (on) => {
    useHipaaModeStore.setState({ hipaaMode: on, settled: true });
    renderDetail({
      channel: 'whatsapp',
      whatsappWindow: { open: false, expiresAt: '2026-09-01T10:00:00Z', reason: 'expired' },
    } as Partial<Message>);
    await waitFor(() => expect(svc.message.getThreadMessages).toHaveBeenCalled());
    await screen.findAllByText(on ? 'Off in HIPAA mode' : /Use an approved template/);
    expect(screen.queryByRole('button', { name: /Use an approved template/ }) === null).toBe(on);
  });
});
