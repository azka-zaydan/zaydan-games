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
export type GifSearch = { ok: true; clips: readonly Clip[]; more: boolean } | { ok: false; reason: GifError };

export interface GifDeps {
  fetch: typeof fetch;
  online: () => boolean;
  now: () => number; // in ms, on a clock that never goes back
  keys: Readonly<Record<GifProvider, string>>; // '' when the build has none
  /** Asks the browser for a clip ahead of time so that it is cached. Never throws. */
  preload(url: string): void;
}

export interface Gifs {
  /** Those that can be asked, in the order of `GIF_PROVIDERS`: the build has a key for them. */
  readonly providers: readonly GifProvider[];
  /** One request, unless this provider, query and page were answered before. A blank query finds nothing, without one. */
  search(provider: GifProvider, query: string, page: number): Promise<GifSearch>;
  /** Remembers a clip the player picked, so that showing it costs no request. */
  keep(clip: Clip): void;
  /**
   * Looks up those of `refs` not known yet, together with what other calls in the same tick want: one request per
   * provider and per GIF_LOOKUP_MAX IDs. The requests to one provider go one after another, and none after one that
   * failed. That provider is then left alone for a while. Never rejects.
   */
  resolve(refs: readonly GifRef[]): Promise<void>;
  /** The clip, looked up when not known yet; null when the provider does not have it or cannot be asked now. */
  find(ref: GifRef): Promise<Clip | null>;
  /** Preloads the video of each of `refs` that is known, each address once. Returns at once. */
  preload(refs: readonly GifRef[]): void;
}

type Answer<T> = { ok: true; value: T } | { ok: false; reason: GifError };

// Without headers of its own a request needs no permission from the other side first.
const REQUEST: RequestInit = { credentials: 'omit' };

// How long a provider is left alone once it has said that there were too many requests.
const PAUSE_MS = 60_000;
// How long it gets no lookup after one that failed: every card of a round would send its own.
const LOOKUP_PAUSE_MS = 30_000;

export function createGifs(deps: GifDeps): Gifs {
  const providers = GIF_PROVIDERS.filter((provider) => deps.keys[provider].trim() !== '');
  const pausedUntil = new Map<GifProvider, number>(); // by the clock of `deps.now`
  const lookupsPausedUntil = new Map<GifProvider, number>(); // by the same clock; searches go on
  const known = new Map<string, Clip | null>(); // by `gifKey`; null for one its provider does not have
  const unsent = new Map<string, GifRef>(); // to be looked up at the end of this tick, by `gifKey`
  let sending: Promise<void> | null = null; // done once `unsent` is on its way
  // The lookup that is on its way or waiting for its turn, by the `gifKey` of each ID in it. Gives whether it worked.
  const lookups = new Map<string, Promise<boolean>>();
  // By address, which is made of the provider, the normalized query in small letters and the page.
  const searches = new Map<string, Promise<GifSearch>>();
  const preloaded = new Set<string>(); // the videos already asked for

  function keep(clip: Clip): void {
    known.set(gifKey(clip), clip);
  }

  /** What `parse` makes of the reply and its HTTP status; it gives null for a reply that is not a success. */
  async function ask<T>(
    provider: GifProvider,
    url: string,
    parse: (reply: unknown, status: number) => T | null,
  ): Promise<Answer<T>> {
    if (!deps.online()) return { ok: false, reason: 'offline' };
    if (!providers.includes(provider)) return { ok: false, reason: 'failed' };
    if (deps.now() < (pausedUntil.get(provider) ?? -Infinity)) return { ok: false, reason: 'limit' };
    try {
      const response = await deps.fetch(url, REQUEST);
      if (response.status === 429) {
        pausedUntil.set(provider, deps.now() + PAUSE_MS);
        return { ok: false, reason: 'limit' };
      }
      const value = parse(await response.json(), response.status);
      return value === null ? { ok: false, reason: 'failed' } : { ok: true, value };
    } catch {
      return { ok: false, reason: 'failed' };
    }
  }

  async function searchAt(provider: GifProvider, url: string): Promise<GifSearch> {
    const answer = await ask(provider, url, (reply, status) => parseGifSearch(provider, reply, status));
    if (!answer.ok) {
      searches.delete(url); // so that a later search asks again
      return answer;
    }
    answer.value.clips.forEach(keep);
    return { ok: true, ...answer.value };
  }

  async function askForIds(provider: GifProvider, refs: readonly GifRef[]): Promise<Answer<Clip[]>> {
    if (deps.now() < (lookupsPausedUntil.get(provider) ?? -Infinity)) return { ok: false, reason: 'failed' };
    const url = gifLookupUrl(
      provider,
      deps.keys[provider],
      refs.map(({ id }) => id),
    );
    const answer = await ask(provider, url, (reply, status) => parseGifLookup(provider, reply, status));
    // A page that went offline on the way says nothing about the provider, and a limit has its own pause.
    if (!answer.ok && answer.reason === 'failed' && deps.online()) {
      lookupsPausedUntil.set(provider, deps.now() + LOOKUP_PAUSE_MS);
    }
    return answer;
  }

  /** Whether it worked. Asks nothing when the lookup `before` it did not: these IDs can be asked for again later. */
  async function lookUp(provider: GifProvider, refs: readonly GifRef[], before: Promise<boolean>): Promise<boolean> {
    const answer = (await before) ? await askForIds(provider, refs) : null;
    const worked = answer?.ok ?? false;
    if (answer?.ok) answer.value.forEach(keep);
    for (const key of refs.map(gifKey)) {
      lookups.delete(key);
      // One that a search or `keep` brought in meanwhile stays.
      if (worked && !known.has(key)) known.set(key, null);
    }
    return worked;
  }

  function send(): void {
    sending = null;
    // One that a search or `keep` brought in since needs no request any more.
    const refs = [...unsent].filter(([key]) => !known.has(key)).map(([, ref]) => ref);
    unsent.clear();
    for (const provider of GIF_PROVIDERS) {
      const wanted = refs.filter((ref) => ref.provider === provider);
      let looking = Promise.resolve(true);
      for (let start = 0; start < wanted.length; start += GIF_LOOKUP_MAX) {
        const batch = wanted.slice(start, start + GIF_LOOKUP_MAX);
        looking = lookUp(provider, batch, looking);
        for (const ref of batch) lookups.set(gifKey(ref), looking);
      }
    }
  }

  async function resolve(refs: readonly GifRef[]): Promise<void> {
    const wanted = refs.filter((ref) => isGifId(ref.provider, ref.id) && !known.has(gifKey(ref)));
    for (const ref of wanted) {
      if (!lookups.has(gifKey(ref))) unsent.set(gifKey(ref), ref);
    }
    // Sent a microtask later: every card on a screen asks for its own GIF, all in one tick.
    if (unsent.size > 0) await (sending ??= Promise.resolve().then(send));
    // Also waits for what an earlier call is asking for.
    await Promise.all(wanted.map((ref) => lookups.get(gifKey(ref))));
  }

  return {
    providers,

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
