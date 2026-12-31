import { createHash } from 'node:crypto';

const PICTURES = 'preset-img/';

export interface BuiltFile {
  path: string;
  hash: string;
}

// The system asks for the large icons when the site is installed, and nobody needs the licenses without a network.
const NOT_OFFLINE = new Set(['icons/icon-512.png', 'icons/maskable-512.png', 'licenses.txt']);

/** Font packages ship one file per script subset; only the Latin woff2 is worth downloading up front. */
function isSkippedFont(name: string): boolean {
  if (name.endsWith('.woff')) return true;
  if (!name.endsWith('.woff2')) return false;
  return !name.includes('-latin-') || name.includes('-latin-ext-');
}

export function toPrecacheUrl(relPath: string): string | null {
  const segments = relPath.split('/');
  const name = segments[segments.length - 1];

  if (segments.some((segment) => segment.startsWith('.'))) return null;
  if (relPath === 'sw.js' || relPath === '_headers' || relPath.startsWith(PICTURES)) return null;
  if (relPath.startsWith('og/')) return null; // only what makes a preview of a link asks for these
  if (NOT_OFFLINE.has(relPath)) return null;
  if (name.endsWith('.map') || isSkippedFont(name)) return null;

  if (relPath === '404.html') return '/404';
  if (name === 'index.html') return `/${relPath.slice(0, -name.length)}`;
  return `/${relPath}`;
}

interface Precache {
  version: string; // changes with everything the worker is made of
  urls: string[]; // kept from the start
  pictures: string[]; // kept once they were shown
}

export function buildPrecache(files: BuiltFile[], template: string): Precache {
  const entries = files
    .flatMap(({ path, hash }) => {
      const url = toPrecacheUrl(path);
      return url === null ? [] : [{ url, hash }];
    })
    .sort((a, b) => (a.url < b.url ? -1 : a.url > b.url ? 1 : 0));

  const pictures = files
    .filter(({ path }) => path.startsWith(PICTURES))
    .map(({ path }) => `/${path}`)
    .sort();

  const version = createHash('sha256')
    .update(entries.map(({ url, hash }) => `${url}:${hash}\n`).join(''))
    .update(pictures.map((url) => `${url}\n`).join('')) // the hash of its source is in each name
    .update(template)
    .digest('hex')
    .slice(0, 16);

  return { version, urls: entries.map(({ url }) => url), pictures };
}
