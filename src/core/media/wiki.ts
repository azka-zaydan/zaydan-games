// Finding a picture through Wikipedia: which requests to make, and what of the replies can be used.
// Everything in a reply was written by strangers, so each value is checked before it goes any further.
import { isBlank, normalizeText } from '../deck/validate';
import { isObject, isPhotoType, sanitizeCredit, type Credit } from './types';

export type WikiLang = 'id' | 'en';
export const WIKI_WANTED = 4; // with fewer candidates than this, the next wiki is asked too
export const WIKI_SHOWN = 6;
export const WIKI_QUERY_MAX = 300;
export const WIKI_LOOKUP_MAX = 50; // files in one request
export const WIKI_ADDRESS_MAX = 7_000; // characters of a lookup's address, since a server refuses a longer one
/**
 * Licences that allow showing a picture as long as its credit goes with it. The whole name has to fit, since what
 * follows can take the permission back; only the code of a country or a body may come after a version, which NC and
 * ND are not.
 */
export const LICENSE_OK = /^(cc0( 1\.0)?|public domain|cc by(-sa)? \d\.\d( (?!n[cd]$)[a-z]{2,4})?)$/i;

// The policy of the pages lets exactly these through.
export const WIKI_API_HOSTS = {
  id: 'id.wikipedia.org',
  en: 'en.wikipedia.org',
  commons: 'commons.wikimedia.org',
} as const satisfies Record<WikiLang | 'commons', string>;
export const WIKI_IMAGE_HOSTS = ['upload.wikimedia.org', 'thumb.wikimedia.org'] as const;

const FILE_PAGES = 'https://commons.wikimedia.org/wiki/';
const COMMONS_PATH = 'wikipedia/commons/'; // a wiki's own files, which may not be free, are elsewhere

export interface PageHit {
  index: number;
  title: string;
  description: string;
  file: string; // without "File:"
  thumb: string;
}

export interface Candidate {
  title: string;
  description: string;
  thumb: string;
  download: string;
  credit: Credit;
  sha1: string;
  restrictions: string;
}

/** The search request for one wiki. */
export function searchUrl(lang: WikiLang, query: string): string {
  return apiUrl(WIKI_API_HOSTS[lang], {
    generator: 'search',
    gsrsearch: [...query.trim()].slice(0, WIKI_QUERY_MAX).join(''),
    gsrnamespace: '0',
    gsrlimit: '10',
    redirects: '1',
    prop: 'pageimages|pageprops|description',
    piprop: 'name|thumbnail',
    pithumbsize: '330',
    pilimit: '10',
    pilicense: 'free',
    ppprop: 'disambiguation',
  });
}

/** The pages of a search reply that have a usable picture, best match first. */
export function parseSearch(reply: unknown): PageHit[] {
  return pagesOf(reply)
    .map(readHit)
    .filter((hit) => hit !== null)
    .sort((a, b) => a.index - b.index);
}

function readHit(page: Record<string, unknown>): PageHit | null {
  const { index, title, description, pageimage: file, pageprops, thumbnail } = page;
  if (typeof index !== 'number' || typeof title !== 'string' || typeof file !== 'string') return null;
  if (isObject(pageprops) && 'disambiguation' in pageprops) return null;
  const thumb = isObject(thumbnail) ? thumbnail.source : undefined;
  if (typeof thumb !== 'string' || !isImageUrl(thumb, COMMONS_PATH) || /\.svg$/i.test(file)) return null;
  return { index, title, description: textOf(description), file, thumb };
}

/** Hits that stand for exact Commons files, so that `infoUrl` and `parseInfo` can be used for them. */
export function fileHits(files: readonly string[]): PageHit[] {
  return files.map((file, index) => ({ index, title: '', description: '', file, thumb: '' }));
}

/** `files` in order, cut into the groups that are looked up in one request each. A file that is too long by itself goes alone. */
export function lookupChunks(files: readonly string[]): string[][] {
  const chunks: string[][] = [];
  let chunk: string[] = [];
  for (const file of files) {
    const fits = chunk.length < WIKI_LOOKUP_MAX && infoUrl(fileHits([...chunk, file])).length <= WIKI_ADDRESS_MAX;
    if (!fits && chunk.length > 0) {
      chunks.push(chunk);
      chunk = [];
    }
    chunk.push(file);
  }
  if (chunk.length > 0) chunks.push(chunk);
  return chunks;
}

/** The Commons request for the files of `hits`. */
export function infoUrl(hits: readonly PageHit[]): string {
  return apiUrl(WIKI_API_HOSTS.commons, {
    titles: hits.map(({ file }) => `File:${file}`).join('|'),
    prop: 'imageinfo',
    iiprop: 'url|size|mime|sha1|extmetadata',
    iiurlwidth: '960',
    iiextmetadatalanguage: 'en',
    iiextmetadatafilter:
      'Artist|Attribution|AttributionRequired|LicenseShortName|LicenseUrl|NonFree|DeletionReason|Restrictions',
  });
}

/** The hits whose Commons record passes the filter, in the order of `hits`, with their credit. `toText` turns HTML into plain text. */
export function parseInfo(reply: unknown, hits: readonly PageHit[], toText: (html: string) => string): Candidate[] {
  const infos = new Map<string, Record<string, unknown>>();
  for (const { title, imageinfo } of pagesOf(reply)) {
    const info: unknown = Array.isArray(imageinfo) ? imageinfo[0] : undefined;
    if (typeof title === 'string' && isObject(info)) infos.set(spaced(title), info);
  }
  return hits
    .map((hit) => {
      const info = infos.get(spaced(`File:${hit.file}`));
      return info ? readCandidate(hit, info, toText) : null;
    })
    .filter((candidate) => candidate !== null);
}

function readCandidate(
  hit: PageHit,
  info: Record<string, unknown>,
  toText: (html: string) => string,
): Candidate | null {
  const { thumburl: download, mime, sha1, descriptionurl, extmetadata } = info;
  if (typeof download !== 'string' || !isImageUrl(download) || !isPhotoType(mime)) return null;
  if (typeof descriptionurl !== 'string' || !descriptionurl.startsWith(FILE_PAGES)) return null;

  const metadata = isObject(extmetadata) ? extmetadata : {};
  const valueOf = (name: string): string => {
    const entry = metadata[name];
    return isObject(entry) ? textOf(entry.value) : '';
  };
  if ('NonFree' in metadata || 'DeletionReason' in metadata) return null;
  const license = valueOf('LicenseShortName');
  if (!LICENSE_OK.test(license)) return null;

  const attribution = toText(valueOf('Attribution'));
  const credit = sanitizeCredit({
    title: spaced(hit.file).replace(/\.[^.]*$/, ''),
    author: isBlank(normalizeText(attribution)) ? toText(valueOf('Artist')) : attribution,
    license,
    // Commons writes some of these links in their old form, and only https ones are kept.
    licenseUrl: valueOf('LicenseUrl').replace(/^http:\/\/creativecommons\.org\//, 'https://creativecommons.org/'),
    source: descriptionurl,
  });
  if (!credit) return null;
  // Whoever has to be named cannot be, so the picture cannot be used.
  if (credit.author === '' && valueOf('AttributionRequired') !== 'false') return null;

  const { title, description, thumb } = hit;
  return { title, description, thumb, download, credit, sha1: textOf(sha1), restrictions: valueOf('Restrictions') };
}

/** Whether a picture's address is on one of Wikimedia's image hosts, under `path` there. */
function isImageUrl(url: string, path = ''): boolean {
  return WIKI_IMAGE_HOSTS.some((host) => url.startsWith(`https://${host}/${path}`));
}

/** `origin=*` is what lets a page on another site read the reply. */
function apiUrl(host: string, params: Record<string, string>): string {
  const query = new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', origin: '*', ...params });
  return `https://${host}/w/api.php?${query}`;
}

function pagesOf(reply: unknown): Record<string, unknown>[] {
  const query = isObject(reply) ? reply.query : undefined;
  const pages = isObject(query) ? query.pages : undefined;
  return Array.isArray(pages) ? pages.filter(isObject) : [];
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** A file's name with spaces, since the replies write it both ways. */
function spaced(name: string): string {
  return name.replaceAll('_', ' ');
}
