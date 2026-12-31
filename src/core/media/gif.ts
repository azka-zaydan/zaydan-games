// GIFs from KLIPY and GIPHY: what an ID of theirs looks like, which requests to make, and what of the replies can
// be used. Everything in a reply was written by strangers, so each value is checked before it goes any further.
import type { GifProvider } from '../deck/types';
import { isBlank, normalizeText } from '../deck/validate';
import { isObject } from './types';

export const GIF_PROVIDERS: readonly GifProvider[] = ['klipy', 'giphy']; // the order of the tabs
export const GIF_PAGE = 12; // results asked for at a time
export const GIF_QUERY_MAX = 50; // code points of a query that are sent
export const GIF_LOOKUP_MAX = 50; // IDs in one lookup

export interface GifRef {
  provider: GifProvider;
  id: string;
}

/** One GIF as a provider described it. Every address has passed `isGifMediaUrl`. */
export interface Clip {
  provider: GifProvider;
  id: string;
  title: string; // '' when the provider gave none
  by: string; // who made or posted it, '' when unknown
  width: number; // of the video, both at least 1
  height: number;
  video: string; // MP4
  image: string; // animated WebP, or the still when there is none
  still: string; // one frame
  preview: string; // a small animated WebP for a results grid, or the still
}

const TITLE_MAX = 100;
const BY_MAX = 60;

const ID_SHAPE: Record<GifProvider, RegExp> = {
  klipy: /^[1-9][0-9]{0,15}$/,
  giphy: /^[A-Za-z0-9]{1,40}$/,
};

export const GIF_API_HOSTS: Record<GifProvider, string> = {
  klipy: 'api.klipy.com',
  giphy: 'api.giphy.com',
};

// The policy of the pages lets exactly these through.
export const GIF_MEDIA_HOSTS: Record<GifProvider, readonly string[]> = {
  klipy: ['static.klipy.com', 'static1.klipy.com', 'static2.klipy.com'],
  giphy: [
    'media.giphy.com',
    'media0.giphy.com',
    'media1.giphy.com',
    'media2.giphy.com',
    'media3.giphy.com',
    'media4.giphy.com',
    'i.giphy.com',
  ],
};

export function isGifId(provider: GifProvider, id: unknown): id is string {
  return typeof id === 'string' && ID_SHAPE[provider].test(id);
}

export function gifKey(ref: GifRef): string {
  return `${ref.provider}:${ref.id}`;
}

export function isGifMediaUrl(provider: GifProvider, url: unknown): url is string {
  // `URL` also takes `https:host/x`, which a page would read as an address of its own.
  if (typeof url !== 'string' || !url.startsWith('https://')) return false;
  try {
    const { protocol, username, password, port, hostname } = new URL(url);
    return protocol === 'https:' && !username && !password && !port && GIF_MEDIA_HOSTS[provider].includes(hostname);
  } catch {
    return false;
  }
}

/** The request for one page of results; `page` counts from 1. */
export function gifSearchUrl(provider: GifProvider, key: string, query: string, page: number): string {
  // The same words with and without capitals are one search here, and an answer is remembered by its address.
  const q = [...normalizeText(query).toLocaleLowerCase('id')].slice(0, GIF_QUERY_MAX).join('');
  if (provider === 'klipy') {
    const params = new URLSearchParams({
      q,
      page: `${page}`,
      per_page: `${GIF_PAGE}`,
      locale: 'id_ID',
      content_filter: 'off',
    });
    return `${klipyBase(key)}/search?${params}`;
  }
  const params = new URLSearchParams({
    api_key: key,
    q,
    limit: `${GIF_PAGE}`,
    offset: `${(page - 1) * GIF_PAGE}`,
    lang: 'id',
  });
  return `https://${GIF_API_HOSTS.giphy}/v1/gifs/search?${params}`;
}

/** The request for the GIFs with these IDs, as many as one request takes. */
export function gifLookupUrl(provider: GifProvider, key: string, ids: readonly string[]): string {
  const list = ids
    .filter((id) => isGifId(provider, id))
    .slice(0, GIF_LOOKUP_MAX)
    .join(',');
  // The providers take the commas between the IDs as they are.
  const query = (params: Record<string, string>) => new URLSearchParams(params).toString().replaceAll('%2C', ',');
  return provider === 'klipy'
    ? `${klipyBase(key)}/items?${query({ ids: list })}`
    : `https://${GIF_API_HOSTS.giphy}/v1/gifs?${query({ api_key: key, ids: list })}`;
}

/** One page of results; null when `reply`, which came with the HTTP status `status`, is not a successful one of that provider. */
export function parseGifSearch(
  provider: GifProvider,
  reply: unknown,
  status = 200,
): { clips: Clip[]; more: boolean } | null {
  const page = isSuccess(status) ? readPage(provider, reply) : null;
  return page && { clips: readClips(provider, page.items), more: page.more };
}

/** The GIFs of a lookup; null when `reply`, which came with the HTTP status `status`, is not a successful one of that provider. */
export function parseGifLookup(provider: GifProvider, reply: unknown, status = 200): Clip[] | null {
  if (provider === 'giphy' && status === 404 && hasNoneOfThem(reply)) return [];
  const page = isSuccess(status) ? readPage(provider, reply) : null;
  return page && readClips(provider, page.items);
}

const isSuccess = (status: number) => status >= 200 && status < 300;

/** What GIPHY sends with a 404 when it has none of the IDs. Where it has some, it leaves the others out of a normal reply. */
function hasNoneOfThem(reply: unknown): boolean {
  const { data, meta } = objectOf(reply);
  return Array.isArray(data) && data.length === 0 && objectOf(meta).status === 404;
}

/** The key is part of the path at KLIPY. */
function klipyBase(key: string): string {
  return `https://${GIF_API_HOSTS.klipy}/api/v1/${encodeURIComponent(key)}/gifs`;
}

/** The list in a successful reply, and whether another page follows it. */
function readPage(provider: GifProvider, reply: unknown): { items: unknown[]; more: boolean } | null {
  if (!isObject(reply)) return null;
  if (provider === 'klipy') {
    if (reply.result !== true) return null;
    const data = objectOf(reply.data);
    return { items: listOf(data.data), more: data.has_next === true };
  }
  if (objectOf(reply.meta).status !== 200) return null;
  const { offset, count, total_count: total } = objectOf(reply.pagination);
  // An empty page is the last one, whatever the total says.
  const more =
    typeof offset === 'number' &&
    typeof count === 'number' &&
    typeof total === 'number' &&
    count > 0 &&
    offset + count < total;
  return { items: listOf(reply.data), more };
}

/** The items that can be shown, in the order given, each ID once. */
function readClips(provider: GifProvider, items: readonly unknown[]): Clip[] {
  const read = provider === 'klipy' ? readKlipy : readGiphy;
  const clips = new Map<string, Clip>();
  for (const item of items) {
    if (!isObject(item) || item.type !== 'gif') continue;
    const clip = read(item);
    if (clip && !clips.has(clip.id)) clips.set(clip.id, clip);
  }
  return [...clips.values()];
}

function readKlipy(item: Record<string, unknown>): Clip | null {
  // KLIPY sends its IDs as numbers, and one too large to be exact would name another GIF.
  const id = Number.isSafeInteger(item.id) ? String(item.id) : item.id;
  if (!isGifId('klipy', id)) return null;
  const file = objectOf(item.file);
  const renditionOf = (size: string, format: string) => objectOf(objectOf(file[size])[format]);
  const urlOf = (format: string, ...sizes: string[]) =>
    firstUrl('klipy', ...sizes.map((size) => renditionOf(size, format).url));

  const video = ['md', 'hd', 'sm']
    .map((size) => {
      const { url, width, height } = renditionOf(size, 'mp4');
      return readVideo('klipy', url, width, height);
    })
    .find((found) => found !== null);
  const still = urlOf('jpg', 'md', 'sm');
  if (!video || !still) return null;
  return {
    provider: 'klipy',
    id,
    title: cutText(item.title, TITLE_MAX),
    by: '',
    ...video,
    image: urlOf('webp', 'md', 'sm') ?? still,
    still,
    preview: urlOf('webp', 'sm', 'xs') ?? still,
  };
}

function readGiphy(item: Record<string, unknown>): Clip | null {
  const { id } = item;
  if (!isGifId('giphy', id)) return null;
  const images = objectOf(item.images);
  const renditionOf = (name: string) => objectOf(images[name]);

  const video = ['fixed_height', 'original']
    .map((name) => {
      const { mp4, width, height } = renditionOf(name);
      return readVideo('giphy', mp4, sizeOfDigits(width), sizeOfDigits(height));
    })
    .find((found) => found !== null);
  const still = firstUrl('giphy', renditionOf('fixed_height_still').url);
  if (!video || !still) return null;
  const by = [objectOf(item.user).display_name, item.username, item.source_tld]
    .map((name) => cutText(name, BY_MAX))
    .find((name) => name !== '');
  return {
    provider: 'giphy',
    id,
    title: cutText(item.title, TITLE_MAX),
    by: by ?? '',
    ...video,
    image: firstUrl('giphy', renditionOf('fixed_height').webp) ?? still,
    still,
    preview: firstUrl('giphy', renditionOf('fixed_height_downsampled').webp, renditionOf('preview_webp').url) ?? still,
  };
}

/** A video with its size, when the address and both sides can be used. */
function readVideo(provider: GifProvider, url: unknown, width: unknown, height: unknown) {
  if (!isGifMediaUrl(provider, url) || !isSide(width) || !isSide(height)) return null;
  return { video: url, width, height };
}

function firstUrl(provider: GifProvider, ...urls: unknown[]): string | undefined {
  return urls.find((url) => isGifMediaUrl(provider, url));
}

function isSide(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;
}

/** GIPHY writes its sizes as strings. */
function sizeOfDigits(value: unknown): number | null {
  return typeof value === 'string' && /^[0-9]+$/.test(value) ? Number(value) : null;
}

/** One line of at most `max` code points; '' when there is nothing to show. */
function cutText(raw: unknown, max: number): string {
  if (typeof raw !== 'string') return '';
  const text = [...normalizeText(raw)].slice(0, max).join('').trimEnd();
  return isBlank(text) ? '' : text;
}

function objectOf(value: unknown): Record<string, unknown> {
  return isObject(value) ? value : {};
}

function listOf(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}
