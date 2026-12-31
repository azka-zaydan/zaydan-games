import { describe, expect, it } from 'vitest';
import worker, { forward } from './worker';

const GAME = 'https://games.zaydan.tech/jidatan/';
const on = (path: string) => forward(new URL(`https://jidatan.zaydan.tech${path}`));

describe('the short address', () => {
  it.each([
    '/',
    '/jidatan/',
    '/a/deep/path.html',
    '//evil.example/',
    '/\\evil.example/',
    '/%2F%2Fevil.example/',
  ])('forwards %s to the game', (path) => {
    expect(on(path).headers.get('Location')).toBe(GAME);
  });

  it.each(['?a=1', '?to=%2Fx%2F&q=a+b%20c&a=2&a=1', '?next=https://evil.example/', '?%23d=1'])(
    'keeps the query %s as it is',
    (query) => {
      expect(on(`/x${query}`).headers.get('Location')).toBe(GAME + query);
    },
  );

  it('forwards an http: request to https:', () => {
    expect(forward(new URL('http://jidatan.zaydan.tech/')).headers.get('Location')).toBe(GAME);
  });

  it('answers 302 with no body', async () => {
    const response = on('/');
    expect(response.status).toBe(302);
    expect(response.body).toBeNull();
    expect(await response.text()).toBe('');
  });

  it('sends these headers and no other', () => {
    expect(Object.fromEntries(on('/').headers)).toEqual({
      location: GAME,
      'strict-transport-security': 'max-age=31536000; includeSubDomains',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'strict-origin-when-cross-origin',
      'cache-control': 'no-store',
    });
  });

  it.each(['GET', 'HEAD', 'POST', 'OPTIONS'])('forwards a %s request', (method) => {
    const response = worker.fetch(new Request('https://jidatan.zaydan.tech/x?a=1', { method }));
    expect(response.status).toBe(302);
    expect(response.headers.get('Location')).toBe(`${GAME}?a=1`);
  });
});
