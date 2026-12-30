// Asks KLIPY and GIPHY for GIFs, and remembers what they answered for as long as the page is open. The network,
// the keys and the browser arrive through `GifDeps`.
import type { GifProvider } from '../core/deck/types';
import { isBlank, normalizeText } from '../core/deck/validate';
import {
  GIF_LOOKUP_MAX,
  GIF_PROVIDERS,
  gifKey,
  gifLookupUrl,
  gifSearchUrl,
  isGifId,
  parseGifLookup,
  parseGifSearch,
  type Clip,
  type GifRef,
} from '../core/media/gif';

export type GifError = 'offline' | 'limit' | 'failed';
export type GifSearch = { ok: true; clips: Clip[]; more: boolean } | { ok: false; reason: GifError };

export interface GifDeps {
  fetch: typeof fetch;
  online: () => boolean;
  keys: Readonly<Record<GifProvider, string>>; // '' when the build has none
  /** Asks the browser for a clip ahead of time so that it is cached. Never throws. */
  preload(url: string): void;
}

export interface Gifs {
  /** One request, unless this provider, query and page were answered before. A blank query finds nothing, without one. */
  search(provider: GifProvider, query: string, page: number): Promise<GifSearch>;
  /** Remembers a clip the player picked, so that showing it costs no request. */
  keep(clip: Clip): void;
  /** Looks up those of `refs` not known yet: one request per provider and per GIF_LOOKUP_MAX IDs. Never rejects. */
  resolve(refs: readonly GifRef[]): Promise<void>;
  /** The clip, looked up when not known yet; null when the provider does not have it or cannot be asked now. */
  find(ref: GifRef): Promise<Clip | null>;
  /** Preloads the video of each of `refs` that is known, each address once. Returns at once. */
  preload(refs: readonly GifRef[]): void;
}

type Answer<T> = { ok: true; value: T } | { ok: false; reason: GifError };

// Without headers of its own a request needs no permission from the other side first.
const REQUEST: RequestInit = { credentials: 'omit' };

export function createGifs(deps: GifDeps): Gifs {
  const known = new Map<string, Clip | null>(); // by `gifKey`; null for one its provider does not have
  const lookups = new Map<string, Promise<void>>(); // the lookup on its way for an ID, by `gifKey`
  // By address, which is made of the provider, the normalized query and the page.
  const searches = new Map<string, Promise<GifSearch>>();
  const preloaded = new Set<string>(); // the videos already asked for

  function keep(clip: Clip): void {
    known.set(gifKey(clip), clip);
  }

  /** What `parse` makes of the reply; it gives null for a reply that is not a success. */
  async function ask<T>(provider: GifProvider, url: string, parse: (reply: unknown) => T | null): Promise<Answer<T>> {
    if (!deps.online()) return { ok: false, reason: 'offline' };
    if (deps.keys[provider] === '') return { ok: false, reason: 'failed' };
    try {
      const response = await deps.fetch(url, REQUEST);
      if (response.status === 429) return { ok: false, reason: 'limit' };
      const value = response.ok ? parse(await response.json()) : null;
      return value === null ? { ok: false, reason: 'failed' } : { ok: true, value };
    } catch {
      return { ok: false, reason: 'failed' };
    }
  }

  async function searchAt(provider: GifProvider, url: string): Promise<GifSearch> {
    const answer = await ask(provider, url, (reply) => parseGifSearch(provider, reply));
    if (!answer.ok) {
      searches.delete(url); // so that a later search asks again
      return answer;
    }
    answer.value.clips.forEach(keep);
    return { ok: true, ...answer.value };
  }

  async function lookUp(provider: GifProvider, refs: readonly GifRef[]): Promise<void> {
    const url = gifLookupUrl(
      provider,
      deps.keys[provider],
      refs.map(({ id }) => id),
    );
    const answer = await ask(provider, url, (reply) => parseGifLookup(provider, reply));
    if (answer.ok) answer.value.forEach(keep);
    for (const key of refs.map(gifKey)) {
      lookups.delete(key);
      // One that a search or `keep` brought in meanwhile stays.
      if (answer.ok && !known.has(key)) known.set(key, null);
    }
  }

  async function resolve(refs: readonly GifRef[]): Promise<void> {
    const wanted = new Map<string, GifRef>();
    for (const ref of refs) {
      const key = gifKey(ref);
      if (isGifId(ref.provider, ref.id) && !known.has(key)) wanted.set(key, ref);
    }
    for (const provider of GIF_PROVIDERS) {
      const unasked = [...wanted.values()].filter((ref) => ref.provider === provider && !lookups.has(gifKey(ref)));
      for (let start = 0; start < unasked.length; start += GIF_LOOKUP_MAX) {
        const batch = unasked.slice(start, start + GIF_LOOKUP_MAX);
        const looking = lookUp(provider, batch);
        for (const ref of batch) lookups.set(gifKey(ref), looking);
      }
    }
    // Also waits for what an earlier call is asking for.
    await Promise.all([...wanted.keys()].map((key) => lookups.get(key)));
  }

  return {
    async search(provider, query, page) {
      if (isBlank(normalizeText(query))) return { ok: true, clips: [], more: false };
      const url = gifSearchUrl(provider, deps.keys[provider], query, page);
      const asked = searches.get(url);
      if (asked) return asked;
      const searching = searchAt(provider, url);
      searches.set(url, searching);
      return searching;
    },

    keep,
    resolve,

    async find(ref) {
      await resolve([ref]);
      return known.get(gifKey(ref)) ?? null;
    },

    preload(refs) {
      for (const ref of refs) {
        const video = known.get(gifKey(ref))?.video;
        if (video === undefined || preloaded.has(video)) continue;
        preloaded.add(video);
        try {
          deps.preload(video);
        } catch {
          // Only a head start is lost: the clip is asked for again when it is shown.
        }
      }
    },
  };
}
