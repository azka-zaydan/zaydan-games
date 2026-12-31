import { GIF_API_HOSTS, GIF_MEDIA_HOSTS } from '../src/core/media/gif';
import { WIKI_API_HOSTS, WIKI_IMAGE_HOSTS } from '../src/core/media/wiki';

const origins = (hosts: readonly string[]) => hosts.map((host) => `https://${host}`).join(' ');

const gifMedia = origins(Object.values(GIF_MEDIA_HOSTS).flat());
const wikiImages = origins(WIKI_IMAGE_HOSTS);
const apis = origins([...Object.values(GIF_API_HOSTS), ...Object.values(WIKI_API_HOSTS)]);

/**
 * What a page may load and send, apart from scripts and styles, whose part Astro writes with the hashes of its own.
 * Who may frame a page can only be said in a header, so that is in `public/_headers`.
 */
export const POLICY = [
  "default-src 'none'",
  "font-src 'self'",
  `img-src 'self' blob: ${gifMedia} ${wikiImages}`, // a stored photo is shown from a blob
  `media-src ${gifMedia}`,
  // Clips are fetched ahead of time, and a picture that was picked is downloaded.
  `connect-src 'self' ${apis} ${gifMedia} ${wikiImages}`,
  "manifest-src 'self'",
  "worker-src 'self'",
  "child-src 'self'", // for the worker, where a browser does not know `worker-src`
  "frame-src 'none'", // which `child-src` would open
  "base-uri 'none'",
  "form-action 'none'",
] as const;
