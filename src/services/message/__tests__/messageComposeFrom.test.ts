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
const NONE = { options: [], defaultFrom: null, chatAccount: null };
const file = () => new File(['x'], 'a.txt', { type: 'text/plain' });
const reply = (fromAddress?: string, messageSourceId?: number) =>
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
    fromAddress,
    messageSourceId
  );
const replyWithFiles = (fromAddress?: string, messageSourceId?: number) =>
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
    fromAddress,
    messageSourceId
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
      chatAccount: null,
    });
    expect(http.get).toHaveBeenCalledWith('/api/messages/7/reply-from');
  });

  it('a backend without the route (404): no options', async () => {
    http.get.mockRejectedValue(Object.assign(new Error('Not found'), { status: 404 }));
    expect(await messageComposeApi.getReplyFrom(7)).toEqual(NONE);
  });

  it('no network: no options', async () => {
    http.get.mockRejectedValue(new Error('Network Error'));
    expect(await messageComposeApi.getReplyFrom(7)).toEqual(NONE);
  });

  it('the one cleaning: junk dropped, no default without options', () => {
    expect(normaliseReplyFrom({ options: [MAIN, 3, null], defaultFrom: MAIN })).toEqual({
      options: [MAIN],
      defaultFrom: MAIN,
      chatAccount: null,
    });
    expect(normaliseReplyFrom({ options: [], defaultFrom: MAIN })).toEqual(NONE);
    expect(normaliseReplyFrom([])).toEqual(NONE);
  });

  it('a chat with no email account: its accounts and preset, with no From options', () => {
    const chatAccount = {
      sources: [
        { id: 3, name: 'Support', address: MAIN },
        { id: 4, name: 'Sales', address: null },
      ],
      suggestedSourceId: 4,
    };
    expect(normaliseReplyFrom({ options: [], defaultFrom: null, chatAccount })).toEqual({
      ...NONE,
      chatAccount,
    });
  });

  it('chatAccount cleaning: entries without an id dropped; a preset not listed is none', () => {
    const raw = {
      options: [],
      chatAccount: {
        sources: [{ id: 3, name: 'Support', address: MAIN }, { id: '4', name: 'x' }, null],
        suggestedSourceId: 4,
      },
    };
    expect(normaliseReplyFrom(raw).chatAccount).toEqual({
      sources: [{ id: 3, name: 'Support', address: MAIN }],
      suggestedSourceId: null,
    });
    // An older backend, or junk: no choice.
    expect(
      normaliseReplyFrom({ options: [], chatAccount: { sources: 'x' } }).chatAccount
    ).toBeNull();
    expect(normaliseReplyFrom({ options: [] }).chatAccount).toBeNull();
  });
});

describe('messageSourceId on the reply (a chat with no email account)', () => {
  it('JSON: carried when given, absent otherwise', async () => {
    await reply(undefined, 4);
    expect(sentJson().messageSourceId).toBe(4);
    expect('fromAddress' in sentJson()).toBe(false);
    http.post.mockClear();
    await reply();
    expect('messageSourceId' in sentJson()).toBe(false);
  });
  it('multipart: carried as its digits when given, absent otherwise', async () => {
    await replyWithFiles(undefined, 4);
    expect(sentForm().get('messageSourceId')).toBe('4');
    http.post.mockClear();
    await replyWithFiles();
    expect(sentForm().has('messageSourceId')).toBe(false);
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
