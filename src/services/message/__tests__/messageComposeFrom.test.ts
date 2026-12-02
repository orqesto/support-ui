/**
 * Reply from alias: the reply-from read and `fromAddress` on every send path, through the real
 * wrappers with the HTTP client mocked.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const http = vi.hoisted(() => ({ post: vi.fn(), get: vi.fn() }));
vi.mock('@/lib/api-client', () => ({ apiClient: http }));

const { messageComposeApi, normaliseReplyFrom } = await import('../messageCompose.api');

const MAIN = 'support@shop.example';
const ALIAS = 'sales@shop.example';
const sentJson = () => http.post.mock.calls[0][1] as Record<string, unknown>;
const sentForm = () => http.post.mock.calls[0][1] as FormData;
const file = () => new File(['x'], 'a.txt', { type: 'text/plain' });
const reply = (fromAddress?: string) =>
  messageComposeApi.reply(
    7,
    '<p>x</p>',
    false,
    false,
    undefined,
    'k1',
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    false,
    fromAddress
  );
const replyWithFiles = (fromAddress?: string) =>
  messageComposeApi.replyWithAttachments(
    7,
    '<p>x</p>',
    [file()],
    false,
    false,
    undefined,
    'k1',
    undefined,
    undefined,
    undefined,
    undefined,
    false,
    fromAddress
  );

beforeEach(() => {
  http.post.mockReset();
  http.post.mockResolvedValue({ data: { success: true } });
  http.get.mockReset();
});

describe('getReplyFrom', () => {
  it('reads the options and the default', async () => {
    http.get.mockResolvedValue({
      data: { success: true, data: { options: [MAIN, ALIAS], defaultFrom: ALIAS } },
    });
    expect(await messageComposeApi.getReplyFrom(7)).toEqual({
      options: [MAIN, ALIAS],
      defaultFrom: ALIAS,
    });
    expect(http.get).toHaveBeenCalledWith('/api/messages/7/reply-from');
  });

  it('a backend without the route (404): no options', async () => {
    http.get.mockRejectedValue(Object.assign(new Error('Not found'), { status: 404 }));
    expect(await messageComposeApi.getReplyFrom(7)).toEqual({ options: [], defaultFrom: null });
  });

  it('no network: no options', async () => {
    http.get.mockRejectedValue(new Error('Network Error'));
    expect(await messageComposeApi.getReplyFrom(7)).toEqual({ options: [], defaultFrom: null });
  });

  it('the one cleaning: junk dropped, no default without options', () => {
    expect(normaliseReplyFrom({ options: [MAIN, 3, null], defaultFrom: MAIN })).toEqual({
      options: [MAIN],
      defaultFrom: MAIN,
    });
    expect(normaliseReplyFrom({ options: [], defaultFrom: MAIN })).toEqual({
      options: [],
      defaultFrom: null,
    });
    expect(normaliseReplyFrom([])).toEqual({ options: [], defaultFrom: null });
  });
});

describe('fromAddress on the reply', () => {
  it('JSON: carried when given', async () => {
    await reply(ALIAS);
    expect(sentJson().fromAddress).toBe(ALIAS);
  });
  it('JSON CONTROL: absent when not given', async () => {
    await reply();
    expect('fromAddress' in sentJson()).toBe(false);
  });
  it('multipart: carried when given', async () => {
    await replyWithFiles(ALIAS);
    expect(sentForm().get('fromAddress')).toBe(ALIAS);
  });
  it('multipart CONTROL: absent when not given', async () => {
    await replyWithFiles();
    expect(sentForm().has('fromAddress')).toBe(false);
  });
  it('compose: carried when given, absent otherwise', async () => {
    const compose = (fromAddress?: string) =>
      messageComposeApi.composeNew({
        messageSourceId: 3,
        to: ['a@example.com'],
        subject: 's',
        content: 'c',
        fromAddress,
      });
    await compose(ALIAS);
    expect(sentForm().get('fromAddress')).toBe(ALIAS);
    http.post.mockClear();
    await compose();
    expect(sentForm().has('fromAddress')).toBe(false);
  });
});
