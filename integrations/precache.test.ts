import { describe, expect, it } from 'vitest';
import { buildPrecache, toPrecacheUrl } from './precache';

describe('toPrecacheUrl', () => {
  it.each([
    ['index.html', '/'],
    ['jidatan/index.html', '/jidatan/'],
    ['404.html', '/404'],
    ['_astro/app.abc123.js', '/_astro/app.abc123.js'],
    ['manifest.webmanifest', '/manifest.webmanifest'],
    ['icons/icon-192.png', '/icons/icon-192.png'],
    ['sw.js', null],
    ['_headers', null],
    ['preset-img/jajan/seblak.webp', null],
    ['og/default.png', null],
    ['privasi/index.html', '/privasi/'],
    ['_astro/app.js.map', null],
    ['.DS_Store', null],
    [
      '_astro/inter-latin-wght-normal.Dx4kXJAl.woff2',
      '/_astro/inter-latin-wght-normal.Dx4kXJAl.woff2',
    ],
    ['_astro/inter-latin-ext-wght-normal.DO1Apj_S.woff2', null],
    ['_astro/inter-cyrillic-wght-normal.JEOLYBOO.woff2', null],
    ['_astro/space-mono-latin-400-normal.BwmOZ3aR.woff', null],
  ])('%s -> %s', (path, url) => {
    expect(toPrecacheUrl(path)).toBe(url);
  });
});

describe('buildPrecache', () => {
  it('builds a sorted url list without excluded files', () => {
    const out = buildPrecache([
      { path: 'jidatan/index.html', hash: 'b' },
      { path: 'sw.js', hash: 'x' },
      { path: 'index.html', hash: 'a' },
    ]);
    expect(out.urls).toEqual(['/', '/jidatan/']);
    expect(out.version).toMatch(/^[0-9a-f]{16}$/);
  });
  it('changes the version when any shipped file changes', () => {
    const a = buildPrecache([{ path: 'index.html', hash: 'a' }]);
    const b = buildPrecache([{ path: 'index.html', hash: 'b' }]);
    expect(a.version).not.toBe(b.version);
  });
  it('keeps the version when only an excluded file changes', () => {
    const a = buildPrecache([{ path: 'index.html', hash: 'a' }, { path: 'sw.js', hash: '1' }]);
    const b = buildPrecache([{ path: 'index.html', hash: 'a' }, { path: 'sw.js', hash: '2' }]);
    expect(a.version).toBe(b.version);
  });
  it('does not depend on input order', () => {
    const files = [
      { path: 'index.html', hash: 'a' },
      { path: 'jidatan/index.html', hash: 'b' },
    ];
    expect(buildPrecache(files).version).toBe(buildPrecache([...files].reverse()).version);
  });
});
