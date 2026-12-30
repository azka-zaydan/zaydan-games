// @vitest-environment node
// idb reads the IDB* classes from globals; each test swaps in an empty factory on top of them.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MediaRecord } from '../core/media/types';

let db: typeof import('./db');
let media: typeof import('./media');

beforeEach(async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.resetModules();
  db = await import('./db');
  media = await import('./media');
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const BYTES = [0, 1, 127, 128, 255];

const credit = {
  title: 'Rendang',
  author: 'Ani',
  license: 'CC BY-SA 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
  source: 'https://commons.wikimedia.org/wiki/File:Rendang.jpg',
};

function make(id: string, createdAt = 1): MediaRecord {
  return { id, bytes: new Uint8Array(BYTES).buffer, type: 'image/webp', width: 4, height: 3, createdAt };
}

/** Writes a record as it is, past every check. */
function putRaw(record: unknown): Promise<boolean> {
  return db.attempt(async (open) => {
    await open.put(db.STORES.media, record);
    return true;
  }, false);
}

function getRaw(id: string): Promise<unknown> {
  return db.attempt<unknown>((open) => open.get(db.STORES.media, id), undefined);
}

/** A connection to the version before the pictures, which holds the upgrade back until it is closed. */
function openVersion1(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(db.DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('kv');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

describe('media', () => {
  it('gives a saved picture back, byte for byte and with its credit', async () => {
    expect(await media.saveMedia({ ...make('m'), credit })).toBe(true);
    const loaded = await media.loadMedia('m');
    expect(loaded).toEqual({ ...make('m'), credit });
    expect([...new Uint8Array(loaded?.bytes ?? new ArrayBuffer(0))]).toEqual(BYTES);
  });

  it('writes a plain copy with only the known fields', async () => {
    const record = { ...make('m'), credit: new Proxy(credit, {}), evil: 1 };
    expect(await media.saveMedia(new Proxy(record, {}))).toBe(true);
    expect(await getRaw('m')).toStrictEqual({ ...make('m'), credit });
  });

  it('refuses what is not a picture, without touching storage', async () => {
    const open = vi.spyOn(indexedDB, 'open');
    expect(await media.saveMedia({ ...make('m'), bytes: new ArrayBuffer(0) })).toBe(false);
    expect(await media.saveMedia({} as MediaRecord)).toBe(false);
    expect(open).not.toHaveBeenCalled();
  });

  it('gives null for a picture that is not there', async () => {
    expect(await media.loadMedia('nope')).toBeNull();
  });

  it('lists ids and times', async () => {
    await media.saveMedia(make('b', 2));
    await media.saveMedia(make('a', 1));
    expect(await media.listMedia()).toEqual([
      { id: 'a', createdAt: 1 },
      { id: 'b', createdAt: 2 },
    ]);
  });

  it('loads a junk record as null and lists it as made long ago', async () => {
    await media.saveMedia(make('m', 5));
    expect(await putRaw({ id: 'x', bytes: 'abc', createdAt: 5 })).toBe(true);
    expect(await media.loadMedia('x')).toBeNull();
    expect(await media.listMedia()).toEqual([
      { id: 'm', createdAt: 5 },
      { id: 'x', createdAt: 0 },
    ]);
  });

  it('deletes the pictures asked for and no others', async () => {
    for (const id of ['a', 'b', 'c']) await media.saveMedia(make(id));
    expect(await media.deleteMedia(['a', 'c'])).toBe(true);
    expect((await media.listMedia()).map(({ id }) => id)).toEqual(['b']);
  });

  it('succeeds in deleting a picture that is not there', async () => {
    expect(await media.deleteMedia(['nope'])).toBe(true);
  });

  it('deletes nothing without opening storage', async () => {
    const open = vi.spyOn(indexedDB, 'open');
    expect(await media.deleteMedia([])).toBe(true);
    expect(open).not.toHaveBeenCalled();
  });

  it('falls back without storage', async () => {
    vi.stubGlobal('indexedDB', undefined);
    expect(await media.saveMedia(make('m'))).toBe(false);
    expect(await media.loadMedia('m')).toBeNull();
    expect(await media.deleteMedia(['m'])).toBe(false);
    expect(await media.listMedia()).toEqual([]);
  });

  it('keeps reads waiting for a database that opens late, and refuses writes meanwhile', async () => {
    const holder = await openVersion1();
    const settled = vi.fn();
    const loaded = media.loadMedia('m');
    const listed = media.listMedia();
    for (const read of [loaded, listed]) void read.then(settled);

    expect(await media.saveMedia(make('m'))).toBe(false);
    expect(await media.deleteMedia(['m'])).toBe(false);
    expect(settled).not.toHaveBeenCalled();

    holder.close();
    expect(await loaded).toBeNull();
    expect(await listed).toEqual([]);
  });
});
