import { describe, expect, it, vi } from 'vitest';
import type { CardMedia, Deck } from '../core/deck/types';
import type { Clip, GifRef } from '../core/media/gif';
import type { Credit, MediaRecord } from '../core/media/types';
import type { Gifs } from './gifs';
import { createPictures, SWEEP_AGE_MS, type MediaStore, type UrlMaker } from './pictures';

const HOUR = 60 * 60 * 1000;

const credit: Credit = {
  title: 'Rendang',
  author: 'Ani',
  license: 'CC BY-SA 4.0',
  source: 'https://commons.wikimedia.org/wiki/File:Rendang.jpg',
};

const record = (id: string, over: Partial<MediaRecord> = {}): MediaRecord => ({
  id,
  bytes: new TextEncoder().encode(id).buffer,
  type: 'image/webp',
  width: 4,
  height: 3,
  createdAt: 0,
  ...over,
});

const photo = (mediaId: string): CardMedia => ({ kind: 'photo', mediaId });
const preset = (file: string): CardMedia => ({ kind: 'preset', file });
const gif: CardMedia = { kind: 'gif', provider: 'giphy', id: 'abc' };

const clipOf = ({ provider, id }: GifRef): Clip => ({
  provider,
  id,
  title: '',
  by: '',
  width: 4,
  height: 3,
  video: `https://i.giphy.com/${id}.mp4`,
  image: `https://i.giphy.com/${id}.webp`,
  still: `https://i.giphy.com/${id}_s.gif`,
  preview: `https://i.giphy.com/${id}_d.webp`,
});

const deckWith = (...mediaIds: string[]): Deck => ({
  id: 'deck:a',
  name: 'hewan',
  style: 'jelasin',
  createdAt: 0,
  updatedAt: 0,
  cards: mediaIds.map((id) => ({ id: `card:${id}`, text: id, media: photo(id) })),
});

/** A store in memory that notes what it is asked. */
function fakeStore(records: readonly MediaRecord[]) {
  const held = new Map(records.map((one) => [one.id, one]));
  const loads: string[] = [];
  const removals: string[][] = [];
  const store: MediaStore = {
    save: async (one) => {
      held.set(one.id, one);
      return true;
    },
    load: async (id) => {
      loads.push(id);
      return held.get(id) ?? null;
    },
    remove: async (ids) => {
      removals.push([...ids]);
      for (const id of ids) held.delete(id);
      return true;
    },
    list: async () => [...held.values()].map(({ id, createdAt }) => ({ id, createdAt })),
  };
  return { store, loads, removals, ids: () => [...held.keys()] };
}

/** Makes `blob:1`, `blob:2` and so on, and notes what it is asked. */
function countingUrls() {
  const created: { text: string; type: string }[] = [];
  const revoked: string[] = [];
  const preloaded: string[] = [];
  const urls: UrlMaker = {
    create: (bytes, type) => {
      created.push({ text: new TextDecoder().decode(bytes), type });
      return `blob:${created.length}`;
    },
    revoke: (url) => {
      revoked.push(url);
    },
    preload: (url) => {
      preloaded.push(url);
    },
  };
  return { urls, created, revoked, preloaded };
}

/** Finds every GIF except those in `gone`, and notes what it is asked. */
function fakeGifs(gone: readonly string[] = []) {
  const resolved: string[][] = [];
  const ahead: string[][] = [];
  const gifs: Gifs = {
    providers: ['giphy'],
    search: async () => ({ ok: false, reason: 'failed' }),
    keep: () => {},
    resolve: async (refs) => {
      resolved.push(refs.map(({ id }) => id));
    },
    find: async (ref) => (gone.includes(ref.id) ? null : clipOf(ref)),
    preload: (refs) => {
      ahead.push(refs.map(({ id }) => id));
    },
  };
  return { gifs, resolved, ahead };
}

function setUp(records: readonly MediaRecord[] = [], builtIn?: (file: string) => Credit | null, gifs?: Gifs) {
  const fake = fakeStore(records);
  const maker = countingUrls();
  return { ...fake, ...maker, pictures: createPictures(fake.store, maker.urls, builtIn, gifs) };
}

/** Holds back every read from now on, with what it found, until the returned function is called. */
function holdReads(store: MediaStore): () => void {
  const load = store.load;
  let answer = () => {};
  const answered = new Promise<void>((resolve) => {
    answer = resolve;
  });
  store.load = async (id) => {
    const found = await load(id);
    await answered;
    return found;
  };
  return answer;
}

/** Lets everything that is already on its way finish. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

const broken = () => {
  throw new Error('broken');
};

describe('url', () => {
  it('makes a URL from the bytes of a photo or a wiki picture', async () => {
    const { pictures, created } = setUp([record('m'), record('n', { type: 'image/png' })]);
    expect(await pictures.url(photo('m'))).toBe('blob:1');
    expect(await pictures.url({ kind: 'wiki', mediaId: 'n' })).toBe('blob:2');
    expect(created).toEqual([
      { text: 'm', type: 'image/webp' },
      { text: 'n', type: 'image/png' },
    ]);
  });

  it('reads and makes once, also for calls that overlap', async () => {
    const { pictures, loads, created } = setUp([record('m')]);
    const both = await Promise.all([pictures.url(photo('m')), pictures.url(photo('m'))]);
    expect(both).toEqual(['blob:1', 'blob:1']);
    expect(await pictures.url(photo('m'))).toBe('blob:1');
    expect(loads).toEqual(['m']);
    expect(created).toHaveLength(1);
  });

  it('gives a built-in picture its address, without storage', async () => {
    const { pictures, loads, created } = setUp();
    expect(await pictures.url(preset('jajan-mulu/rendang.webp'))).toBe('/preset-img/jajan-mulu/rendang.webp');
    expect(loads).toEqual([]);
    expect(created).toEqual([]);
  });

  it('has none for a built-in picture that builtIn has no credit for', async () => {
    const { pictures } = setUp([], (file) => (file === 'a/b.webp' ? credit : null));
    expect(await pictures.url(preset('a/lama.webp'))).toBeNull();
    expect(await pictures.url(preset('a/b.webp'))).toBe('/preset-img/a/b.webp');
  });

  it('has none for a gif or for no picture', async () => {
    const { pictures, loads } = setUp();
    expect(await pictures.url(gif)).toBeNull();
    expect(await pictures.url(undefined)).toBeNull();
    expect(loads).toEqual([]);
  });

  it('gives null for a picture whose bytes are gone, and looks again the next time', async () => {
    const { pictures, store, loads } = setUp();
    expect(await pictures.url(photo('m'))).toBeNull();
    await store.save(record('m'));
    expect(await pictures.url(photo('m'))).toBe('blob:1');
    expect(loads).toEqual(['m', 'm']);
  });

  it.each<[string, MediaStore['load']]>([
    ['rejects', () => Promise.reject(new Error('broken'))],
    ['throws', broken],
  ])('gives null when the read %s, and looks again the next time', async (_, load) => {
    const { pictures, store } = setUp([record('m')]);
    vi.spyOn(store, 'load').mockImplementationOnce(load);
    expect(await pictures.url(photo('m'))).toBeNull();
    expect(await pictures.url(photo('m'))).toBe('blob:1');
  });

  it('gives null when no URL can be made', async () => {
    const { pictures, urls } = setUp([record('m')]);
    vi.spyOn(urls, 'create').mockImplementationOnce(broken);
    expect(await pictures.url(photo('m'))).toBeNull();
    expect(await pictures.url(photo('m'))).toBe('blob:1');
  });
});

describe('add', () => {
  it('stores a picture', async () => {
    const { pictures, ids } = setUp();
    expect(await pictures.add(record('m'))).toBe(true);
    expect(ids()).toEqual(['m']);
    expect(await pictures.url(photo('m'))).toBe('blob:1');
  });

  it('resolves false when storage refuses, and the picture then has no URL', async () => {
    const { pictures, store } = setUp();
    store.save = async () => false;
    expect(await pictures.add(record('m'))).toBe(false);
    expect(await pictures.url(photo('m'))).toBeNull();
  });

  it('resolves false when the store throws', async () => {
    const { pictures, store } = setUp();
    store.save = broken;
    expect(await pictures.add(record('m'))).toBe(false);
  });
});

describe('credit', () => {
  it('gives a stored picture its own credit, from the read that makes its URL', async () => {
    const { pictures, loads } = setUp([record('m', { credit })]);
    const both = await Promise.all([pictures.url(photo('m')), pictures.credit(photo('m'))]);
    expect(both).toEqual(['blob:1', credit]);
    expect(await pictures.credit({ kind: 'wiki', mediaId: 'm' })).toEqual(credit);
    expect(loads).toEqual(['m']);
  });

  it('has none for a picture without one, a missing picture, a gif or no picture', async () => {
    const { pictures } = setUp([record('m')], () => credit);
    for (const media of [photo('m'), photo('gone'), gif, undefined]) {
      expect(await pictures.credit(media)).toBeNull();
    }
  });

  it('asks builtIn for the credit of a built-in picture, by its file', async () => {
    const builtIn = (file: string) => (file === 'jajan-mulu/rendang.webp' ? credit : null);
    const { pictures, loads } = setUp([], builtIn);
    expect(await pictures.credit(preset('jajan-mulu/rendang.webp'))).toEqual(credit);
    expect(await pictures.credit(preset('jajan-mulu/bakso.webp'))).toBeNull();
    expect(loads).toEqual([]);
  });

  it('has none for a built-in picture without builtIn', async () => {
    const { pictures } = setUp();
    expect(await pictures.credit(preset('jajan-mulu/rendang.webp'))).toBeNull();
  });
});

describe('warm', () => {
  it('reads the stored pictures and preloads a built-in file once', async () => {
    const { pictures, loads, preloaded } = setUp([record('m'), record('n')]);
    pictures.warm([photo('m'), preset('a/b.webp'), undefined, gif, preset('a/b.webp'), photo('n')]);
    await settle();
    pictures.warm([preset('a/b.webp')]);
    pictures.close();
    pictures.warm([preset('a/b.webp')]);
    expect(loads).toEqual(['m', 'n']);
    expect(preloaded).toEqual(['/preset-img/a/b.webp']);
  });

  it('does not preload a built-in picture that builtIn has no credit for', () => {
    const { pictures, preloaded } = setUp([], (file) => (file === 'a/b.webp' ? credit : null));
    pictures.warm([preset('a/lama.webp'), preset('a/b.webp')]);
    expect(preloaded).toEqual(['/preset-img/a/b.webp']);
  });

  it('leaves the URL ready, with no further read', async () => {
    const { pictures, loads, created } = setUp([record('m')]);
    pictures.warm([photo('m')]);
    await settle();
    expect(created).toHaveLength(1);
    expect(await pictures.url(photo('m'))).toBe('blob:1');
    expect(loads).toEqual(['m']);
  });

  it('keeps a throwing store or preload to itself and carries on', async () => {
    const { pictures, store, urls } = setUp([record('n')]);
    const preload = vi.spyOn(urls, 'preload').mockImplementation(broken);
    const load = store.load;
    store.load = (id) => (id === 'm' ? broken() : load(id));
    expect(() => pictures.warm([preset('a/b.webp'), photo('m'), photo('n')])).not.toThrow();
    expect(() => pictures.warm([preset('a/b.webp')])).not.toThrow();
    await settle();
    expect(preload).toHaveBeenCalledTimes(1);
    expect(await pictures.url(photo('n'))).toBe('blob:1');
  });
});

describe('gif cards', () => {
  const gifOf = (id: string): CardMedia => ({ kind: 'gif', provider: 'giphy', id });

  it('shows the still of the clip, without storage', async () => {
    const { pictures, loads, created } = setUp([], undefined, fakeGifs(['hilang']).gifs);
    expect(await pictures.url(gif)).toBe('https://i.giphy.com/abc_s.gif');
    expect(await pictures.url(gifOf('hilang'))).toBeNull();
    expect(loads).toEqual([]);
    expect(created).toEqual([]);
  });

  it('gives the clip of a gif, and none for other media', async () => {
    const { pictures } = setUp([record('m')], () => credit, fakeGifs(['hilang']).gifs);
    expect(await pictures.clip(gif)).toStrictEqual(clipOf({ provider: 'giphy', id: 'abc' }));
    for (const media of [gifOf('hilang'), photo('m'), preset('a/b.webp'), undefined]) {
      expect(await pictures.clip(media)).toBeNull();
    }
  });

  it('has nothing for a gif without the service', async () => {
    const { pictures } = setUp();
    expect(pictures.gifs).toBeNull();
    expect(await pictures.url(gif)).toBeNull();
    expect(await pictures.clip(gif)).toBeNull();
    expect(() => pictures.warm([gif])).not.toThrow();
    expect(() => pictures.ahead([gif])).not.toThrow();
  });

  it('hands out the service', () => {
    const { gifs } = fakeGifs();
    expect(setUp([], undefined, gifs).pictures.gifs).toBe(gifs);
  });

  it('warms all gifs in one call, next to the other pictures', async () => {
    const { gifs, resolved, ahead } = fakeGifs();
    const { pictures, loads, preloaded } = setUp([record('m')], undefined, gifs);
    pictures.warm([gifOf('a'), photo('m'), gifOf('b'), gifOf('c'), undefined, preset('a/b.webp'), gifOf('d'), gifOf('e')]);
    await settle();
    expect(resolved).toEqual([['a', 'b', 'c', 'd', 'e']]);
    expect(loads).toEqual(['m']);
    expect(preloaded).toEqual(['/preset-img/a/b.webp']);
    expect(ahead).toEqual([]);
  });

  it('preloads the clips of the cards about to come up', () => {
    const { gifs, ahead } = fakeGifs();
    const { pictures, loads, preloaded } = setUp([record('m')], undefined, gifs);
    pictures.ahead([gifOf('a'), photo('m'), undefined, preset('a/b.webp'), gifOf('b')]);
    expect(ahead).toEqual([['a', 'b']]);
    expect(loads).toEqual([]);
    expect(preloaded).toEqual([]);
  });
});

describe('release', () => {
  it('removes what no deck points at and revokes only its URL', async () => {
    const { pictures, removals, revoked, ids } = setUp([record('a'), record('b')]);
    await pictures.url(photo('a'));
    await pictures.url(photo('b'));
    await pictures.release(['a', 'b'], [deckWith('a')]);
    expect(removals).toEqual([['b']]);
    expect(ids()).toEqual(['a']);
    expect(revoked).toEqual(['blob:2']);
    expect(await pictures.url(photo('a'))).toBe('blob:1');
    expect(await pictures.url(photo('b'))).toBeNull();
  });

  it('asks the store nothing when every picture is still used', async () => {
    const { pictures, removals } = setUp([record('a')]);
    await pictures.release(['a'], [deckWith('a')]);
    expect(removals).toEqual([]);
  });

  it.each<[string, MediaStore['remove']]>([
    ['fails', async () => false],
    ['rejects', () => Promise.reject(new Error('broken'))],
    ['throws', broken],
  ])('keeps the URL when the removal %s', async (_, remove) => {
    const { pictures, store, revoked } = setUp([record('a')]);
    await pictures.url(photo('a'));
    store.remove = remove;
    await expect(pictures.release(['a'], [])).resolves.toBeUndefined();
    expect(revoked).toEqual([]);
    expect(await pictures.url(photo('a'))).toBe('blob:1');
  });

  it('makes no URL for a picture removed while it is being read', async () => {
    const { pictures, store, created } = setUp([record('a')]);
    const answer = holdReads(store);
    const url = pictures.url(photo('a'));
    await pictures.release(['a'], []);
    answer();
    expect(await url).toBeNull();
    expect(created).toEqual([]);
  });
});

describe('sweep', () => {
  const now = 100 * HOUR;

  it('removes what no deck points at once it is more than a day old, and revokes its URL', async () => {
    const { pictures, removals, revoked, ids } = setUp([
      record('old', { createdAt: now - 25 * HOUR }),
      record('young', { createdAt: now - 23 * HOUR }),
      record('a-day', { createdAt: now - 24 * HOUR }),
      record('ahead', { createdAt: now + HOUR }),
      record('used', { createdAt: 0 }),
    ]);
    await pictures.url(photo('old'));
    await pictures.url(photo('used'));
    await pictures.sweep([deckWith('used')], [], now);
    expect(SWEEP_AGE_MS).toBe(24 * HOUR);
    expect(removals).toEqual([['old']]);
    expect(ids()).toEqual(['young', 'a-day', 'ahead', 'used']);
    expect(revoked).toEqual(['blob:1']);
  });

  it('keeps what may belong to a deck that could not be read', async () => {
    const { pictures, ids } = setUp([record('old'), record('spared')]);
    await pictures.sweep([], ['spared'], now);
    expect(ids()).toEqual(['spared']);
  });

  it.each<[string, Partial<MediaStore>]>([
    ['listing rejects', { list: () => Promise.reject(new Error('broken')) }],
    ['listing throws', { list: broken }],
    ['removal rejects', { remove: () => Promise.reject(new Error('broken')) }],
    ['removal throws', { remove: broken }],
  ])('does not throw when %s', async (_, failing) => {
    const { pictures, store, ids } = setUp([record('a')]);
    Object.assign(store, failing);
    await expect(pictures.sweep([], [], now)).resolves.toBeUndefined();
    expect(ids()).toEqual(['a']);
  });
});

describe('close', () => {
  it('revokes each URL once', async () => {
    const { pictures, revoked } = setUp([record('m'), record('n')]);
    await pictures.url(photo('m'));
    await pictures.url(photo('n'));
    await pictures.url(photo('m'));
    pictures.close();
    pictures.close();
    expect(revoked).toEqual(['blob:1', 'blob:2']);
  });

  it('leaves the object working', async () => {
    const { pictures, loads } = setUp([record('m')]);
    await pictures.url(photo('m'));
    pictures.close();
    expect(await pictures.url(photo('m'))).toBe('blob:2');
    expect(loads).toEqual(['m', 'm']);
  });

  it('makes no URL for a read it has overtaken, and does not disturb the read made after it', async () => {
    const { pictures, store, created } = setUp([record('m')]);
    const answer = holdReads(store);
    const before = pictures.url(photo('m'));
    pictures.close();
    const after = pictures.url(photo('m'));
    answer();
    expect(await before).toBeNull();
    expect(await after).toBe('blob:1');
    expect(await pictures.url(photo('m'))).toBe('blob:1');
    expect(created).toHaveLength(1);
  });
});
