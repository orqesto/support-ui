/**
 * Records every HTTP request a test makes, at the lowest level there is (XMLHttpRequest, which
 * axios uses in the browser, and fetch). Install it BEFORE the app's modules load: axios picks its
 * transport once.
 */
import { vi } from 'vitest';

export type RecordedRequest = { method: string; path: string; asked: string; at: number };
export type FakeAnswer = { status?: number; body?: unknown; delayMs?: number };

const noRows = { notifications: [], total: 0, unreadTotal: 0, hasMore: false };
/**
 * An empty bell list, for the bell reads (`/api/notifications`, `/by-kind?kinds=…`); `undefined`
 * for any other path. The default `data: []` is no list: a bell reads it as a FAILED read, and a
 * failed bell re-reads once on the socket's first connect.
 */
export const emptyBellAnswer = (path: string, search: string): FakeAnswer | undefined => {
  const ok = (data: unknown): FakeAnswer => ({ body: { success: true, data } });
  if (path === '/api/notifications') return ok(noRows);
  if (path !== '/api/notifications/by-kind') return undefined;
  const kinds = new URLSearchParams(search).get('kinds')?.split(',') ?? [];
  return ok({ byKind: Object.fromEntries(kinds.map((kind) => [kind, noRows])) });
};

export const recordRequests = (
  /** `search`: the query string (`?kinds=a,b`), for an answer that depends on it. */
  answer: (path: string, method: string, search: string) => FakeAnswer = () => ({})
): { requests: RecordedRequest[]; clear: () => void } => {
  const requests: RecordedRequest[] = [];
  const note = (method: string, url: string, body: unknown = ''): string => {
    const { pathname: path, search } = new URL(url, 'http://localhost');
    const sent = typeof body === 'string' ? body : '';
    const asked = `${method.toUpperCase()} ${path}${search} ${sent}`.trim();
    requests.push({ method: method.toUpperCase(), path, asked, at: Date.now() });
    return path;
  };

  class FakeXhr extends EventTarget {
    readyState = 0;
    status = 0;
    statusText = '';
    responseText = '';
    response = '';
    responseType = '';
    responseURL = '';
    timeout = 0;
    withCredentials = false;
    upload = new EventTarget();
    onloadend: (() => void) | null = null;
    onabort: (() => void) | null = null;
    onerror: (() => void) | null = null;
    ontimeout: (() => void) | null = null;
    private method = 'GET';
    private url = '';
    private aborted = false;
    open(method: string, url: string) {
      this.method = method;
      this.url = url;
      this.readyState = 1;
    }
    setRequestHeader() {}
    getAllResponseHeaders() {
      return 'content-type: application/json\r\n';
    }
    abort() {
      this.aborted = true;
      this.onabort?.();
    }
    send(sent?: unknown) {
      const path = note(this.method, this.url, sent);
      const { search } = new URL(this.url, 'http://localhost');
      const {
        status = 200,
        body = { success: true, data: [] },
        delayMs = 1,
      } = answer(path, this.method.toUpperCase(), search);
      setTimeout(() => {
        if (this.aborted) return;
        this.readyState = 4;
        this.status = status;
        this.responseText = JSON.stringify(body);
        this.response = this.responseText;
        this.onloadend?.();
      }, delayMs);
    }
  }
  vi.stubGlobal('XMLHttpRequest', FakeXhr);
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    note(init?.method ?? 'GET', url);
    return Promise.resolve(new Response('{}', { status: 200 }));
  });
  return { requests, clear: () => void requests.splice(0) };
};
