import { createHash } from 'node:crypto';

export interface BuiltFile {
  path: string;
  hash: string;
}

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
  if (relPath === 'sw.js' || relPath === '_headers' || relPath.startsWith('preset-img/')) return null;
  if (relPath.startsWith('og/')) return null; // only what makes a preview of a link asks for these
  if (name.endsWith('.map') || isSkippedFont(name)) return null;

  if (relPath === '404.html') return '/404';
  if (name === 'index.html') return `/${relPath.slice(0, -name.length)}`;
  return `/${relPath}`;
}

export function buildPrecache(files: BuiltFile[]): { version: string; urls: string[] } {
  const entries = files
    .flatMap(({ path, hash }) => {
      const url = toPrecacheUrl(path);
      return url === null ? [] : [{ url, hash }];
    })
    .sort((a, b) => (a.url < b.url ? -1 : a.url > b.url ? 1 : 0));

  const version = createHash('sha256')
    .update(entries.map(({ url, hash }) => `${url}:${hash}\n`).join(''))
    .digest('hex')
    .slice(0, 16);

  return { version, urls: entries.map(({ url }) => url) };
}
