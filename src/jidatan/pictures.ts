// The pictures on cards: kept in storage, and shown through URLs that are made once and revoked with the
// picture. Storage arrives through `MediaStore`, and everything the browser does with a URL through `UrlMaker`.
import type { CardMedia, Deck } from '../core/deck/types';
import type { Clip, GifRef } from '../core/media/gif';
import { isStored, presetUrl, unreferenced } from '../core/media/refs';
import type { Credit, MediaRecord } from '../core/media/types';
import type { Gifs } from './gifs';

/** A picture no deck points at is kept this long: it may belong to a card that is not saved yet. */
export const SWEEP_AGE_MS = 24 * 60 * 60 * 1000;

export interface MediaStore {
  save(record: MediaRecord): Promise<boolean>;
  load(id: string): Promise<MediaRecord | null>;
  remove(ids: readonly string[]): Promise<boolean>;
  list(): Promise<{ id: string; createdAt: number }[]>;
}

export interface UrlMaker {
  create(bytes: ArrayBuffer, type: string): string;
  revoke(url: string): void;
  /** Asks the browser for a built-in picture ahead of time, so that it is cached. Never throws. */
  preload(url: string): void;
}

export interface Pictures {
  /** Stores a picture. Resolves false when storage refuses it. */
  add(record: MediaRecord): Promise<boolean>;
  /** A URL to show the card's picture with, or null when it has none, its bytes are gone or its credit is missing from `builtIn`. Made once per picture. For a GIF, the still of its clip. */
  url(media: CardMedia | undefined): Promise<string | null>;
  /** The credit of a picture, if it has one: a stored picture's own, a built-in picture's through `builtIn`. */
  credit(media: CardMedia | undefined): Promise<Credit | null>;
  /** Starts making these pictures ready: stored ones are read and given a URL, built-in ones are preloaded, GIFs are looked up together. Returns at once, never throws. */
  warm(media: readonly (CardMedia | undefined)[]): void;
  /** The clip of a GIF card; null for any other media, without `gifs`, or when it cannot be found. */
  clip(media: CardMedia | undefined): Promise<Clip | null>;
  /** Preloads the clips of these cards, for the ones about to come up. */
  ahead(media: readonly (CardMedia | undefined)[]): void;
  /** The service behind GIF cards, for the search; null without one. */
  readonly gifs: Gifs | null;
  /** Removes those of `ids` that none of `decks` points at, and revokes their URLs. */
  release(ids: readonly string[], decks: readonly Deck[]): Promise<void>;
  /** Removes stored pictures that none of `decks` points at, that are not in `spared` and that are older than SWEEP_AGE_MS. */
  sweep(decks: readonly Deck[], spared: readonly string[], now: number): Promise<void>;
  /** Revokes every URL made so far. */
  close(): void;
}

/** What a stored picture is shown with. */
interface Shown {
  url: string;
  credit: Credit | null;
}

/** A store answers with a fallback rather than throw. One that throws all the same is stopped here. */
async function quietly<T>(run: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await run();
  } catch {
    return fallback;
  }
}

function gifsAmong(media: readonly (CardMedia | undefined)[]): GifRef[] {
  return media.filter((one) => one?.kind === 'gif');
}

/**
 * `builtIn` gives the credit of a built-in picture by its file; without it built-in pictures have none.
 * One it has no credit for is not shown: a copied card can point at a file that was replaced since.
 * `gifs` finds the clips of GIF cards; without it they have no picture.
 */
export function createPictures(
  store: MediaStore,
  urls: UrlMaker,
  builtIn?: (file: string) => Credit | null,
  gifs?: Gifs,
): Pictures {
  const reads = new Map<string, Promise<Shown | null>>(); // stored pictures read or being read, by id
  const made = new Map<string, string>(); // the URLs to revoke, by id
  const preloaded = new Set<string>(); // built-in files already asked for

  function read(id: string): Promise<Shown | null> {
    const known = reads.get(id);
    if (known) return known;
    const reading: Promise<Shown | null> = quietly(async () => {
      const record = await store.load(id);
      // Dropped while it was being read: a URL made now would never be revoked.
      if (!record || reads.get(id) !== reading) return null;
      const url = urls.create(record.bytes, record.type);
      made.set(id, url);
      return { url, credit: record.credit ?? null };
    }, null);
    reads.set(id, reading);
    // Finding nothing is not remembered, so that a later call asks storage again.
    void reading.then((shown) => {
      if (!shown && reads.get(id) === reading) reads.delete(id);
    });
    return reading;
  }

  function forget(id: string): void {
    reads.delete(id);
    const url = made.get(id);
    if (url === undefined) return;
    made.delete(id);
    urls.revoke(url);
  }

  // What storage does not remove keeps its URL, and is found again by a later sweep.
  async function discard(ids: readonly string[]): Promise<void> {
    if (ids.length === 0) return;
    if (!(await quietly(() => store.remove(ids), false))) return;
    for (const id of ids) forget(id);
  }

  function isShowable(file: string): boolean {
    return builtIn === undefined || builtIn(file) !== null;
  }

  function preload(file: string): void {
    if (preloaded.has(file) || !isShowable(file)) return;
    preloaded.add(file);
    try {
      urls.preload(presetUrl(file));
    } catch {
      // Only a head start is lost: the picture is asked for again when it is shown.
    }
  }

  async function clip(media: CardMedia | undefined): Promise<Clip | null> {
    return media?.kind === 'gif' && gifs ? gifs.find(media) : null;
  }

  return {
    add: (record) => quietly(() => store.save(record), false),

    async url(media) {
      if (!media) return null;
      if (isStored(media)) return (await read(media.mediaId))?.url ?? null;
      if (media.kind === 'gif') return (await clip(media))?.still ?? null;
      return media.kind === 'preset' && isShowable(media.file) ? presetUrl(media.file) : null;
    },

    async credit(media) {
      if (!media) return null;
      if (isStored(media)) return (await read(media.mediaId))?.credit ?? null;
      return media.kind === 'preset' ? (builtIn?.(media.file) ?? null) : null;
    },

    warm(media) {
      for (const one of media) {
        if (!one) continue;
        if (isStored(one)) void read(one.mediaId);
        else if (one.kind === 'preset') preload(one.file);
      }
      const refs = gifsAmong(media);
      if (refs.length > 0) void gifs?.resolve(refs);
    },

    clip,
    ahead: (media) => gifs?.preload(gifsAmong(media)),
    gifs: gifs ?? null,

    release: (ids, decks) => discard(unreferenced(ids, decks)),

    async sweep(decks, spared, now) {
      const kept = new Set(spared);
      const listed = await quietly(() => store.list(), []);
      const old = listed.filter(({ createdAt }) => now - createdAt > SWEEP_AGE_MS).map(({ id }) => id);
      await discard(unreferenced(old, decks).filter((id) => !kept.has(id)));
    },

    close() {
      for (const url of made.values()) urls.revoke(url);
      made.clear();
      reads.clear();
    },
  };
}
