import { afterEach, describe, expect, it } from 'vitest';
import {
  afterLoginPath,
  loginPathFor,
  rememberNextForSso,
  safeNextPath,
  takeSsoNextPath,
} from '../postLoginRedirect';

afterEach(() => sessionStorage.clear());

describe('postLoginRedirect', () => {
  it('a signed-out ticket link goes to /login carrying the whole address', () => {
    expect(loginPathFor({ pathname: '/tickets', search: '?id=101&needs=yes', hash: '' })).toBe(
      `/login?next=${encodeURIComponent('/tickets?id=101&needs=yes')}`
    );
    expect(loginPathFor({ pathname: '/tickets/101' })).toBe('/login?next=%2Ftickets%2F101');
  });

  it('the auth pages and the bare root carry nothing (no /login?next=/login loop)', () => {
    for (const pathname of ['/', '/login', '/signup', '/forgot-password', '/reset-password']) {
      expect(loginPathFor({ pathname, search: '?x=1' })).toBe('/login');
    }
  });

  it('the single sign-on return page is not an address to come back to (it would wait on itself)', () => {
    expect(loginPathFor({ pathname: '/sso/callback', search: '?sso=ok' })).toBe('/login');
    expect(safeNextPath('/sso/callback')).toBeNull();
    // As the router matches: letter case and a trailing slash make no other page.
    // Nor does an escaped letter.
    for (const same of [
      '/sso/callback/',
      '/SSO/Callback',
      '/Login/',
      '/sso/callback/?sso=ok',
      '/sso/c%61llback',
    ]) {
      expect(safeNextPath(same)).toBeNull();
    }
    // CONTROL: any other page keeps its address as it was written.
    expect(safeNextPath('/Tickets/7/')).toBe('/Tickets/7/');
    // …also one whose escapes cannot be read, and one with an escaped slash in it.
    expect(safeNextPath('/kb/100%')).toBe('/kb/100%');
    expect(safeNextPath('/kb/a%2Fb')).toBe('/kb/a%2Fb');
  });

  it('after login: next wins, otherwise the dashboard', () => {
    expect(afterLoginPath('?next=%2Ftickets%2F101')).toBe('/tickets/101');
    expect(afterLoginPath('?next=%2Ftickets%3Fid%3D101%26sort%3DcreatedAt')).toBe(
      '/tickets?id=101&sort=createdAt'
    );
    expect(afterLoginPath('')).toBe('/dashboard');
  });

  it('never leaves the site: absolute, protocol-relative, backslash and script values are dropped', () => {
    for (const bad of [
      'https://evil.example/x',
      '//evil.example/x',
      '/\\evil.example',
      'javascript:alert(1)',
      'tickets/101',
      '',
      // A browser drops tabs and line breaks before it reads an address: these are `//host`.
      '/\t/evil.example',
      '/\n/evil.example',
      '/\r\\evil.example',
      '/tickets\u0000',
    ]) {
      expect(safeNextPath(bad)).toBeNull();
      expect(afterLoginPath(`?next=${encodeURIComponent(bad)}`)).toBe('/dashboard');
    }
  });

  it('SSO: the address survives the identity-provider round trip, once', () => {
    rememberNextForSso('?next=%2Ftickets%2F101');
    expect(takeSsoNextPath()).toBe('/tickets/101');
    expect(takeSsoNextPath()).toBe('/dashboard');
  });

  it('SSO without next clears an older parked address', () => {
    rememberNextForSso('?next=%2Ftickets%2F101');
    rememberNextForSso('');
    expect(takeSsoNextPath()).toBe('/dashboard');
  });

  it('SSO: a planted unsafe value in storage is not followed', () => {
    sessionStorage.setItem('odly:post-login-next', '//evil.example');
    expect(takeSsoNextPath()).toBe('/dashboard');
  });
});
