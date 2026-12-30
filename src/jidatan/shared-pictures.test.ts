import { describe, expect, it } from 'vitest';
import commons from '../core/media/fixtures/commons.json';
import type { MediaRecord } from '../core/media/types';
import type { Imported } from '../device/photo';
import { fetchSharedPictures, type SharedPictureDeps } from './shared-pictures';

const [FOUND, MISSING, OTHER] = ['Rendang Padang.jpg', 'Tidak ada.jpg', 'Nasi Padang.png'];
const PHOTO: Imported = { ok: true, bytes: new Uint8Array([1, 2, 3]).buffer, type: 'image/jpeg', width: 960, height: 720 };

interface Options {
  download?: (url: string) => Response; // what a picture's address answers
  imported?: (nth: number) => Imported;
  added?: (nth: number) => boolean;
  stopped?: (log: Log) => boolean;
}

interface Log {
  asked: string[]; // every address fetched
  records: MediaRecord[]; // every record handed to `add`
  progress: [number, number][];
}

const image = () => new Response('abc', { headers: { 'content-type': 'image/jpeg' } });
const downloadsOf = (log: Log) => log.asked.filter((url) => new URL(url).host !== 'commons.wikimedia.org');

/** Commons answers with the recorded reply, and a picture's address with `download`. */
function setUp({ download = image, imported = () => PHOTO, added = () => true, stopped = () => false }: Options = {}) {
  const log: Log = { asked: [], records: [], progress: [] };
  let imports = 0;
  let ids = 0;
  const deps: SharedPictureDeps = {
    wiki: {
      fetch: async (input) => {
        const url = String(input);
        log.asked.push(url);
        return new URL(url).host === 'commons.wikimedia.org' ? new Response(JSON.stringify(commons)) : download(url);
      },
      online: () => true,
      toText: (html) => html.replace(/<script>.*?<\/script>|<[^>]*>/g, ' '),
    },
    importPhoto: async () => imported(++imports),
    add: async (record) => {
      log.records.push(record);
      return added(log.records.length);
    },
    newId: () => `id-${++ids}`,
    now: () => 1000,
    onProgress: (done, total) => log.progress.push([done, total]),
    stopped: () => stopped(log),
  };
  return { deps, log };
}

describe('fetchSharedPictures', () => {
  it('stores what it can find and download, with its credit', async () => {
    const { deps, log } = setUp({
      download: (url) => (url.includes('Nasi_Padang') ? new Response('', { status: 404 }) : image()),
    });
    const ids = await fetchSharedPictures(Object.freeze([FOUND, MISSING, OTHER]), deps);
    expect([...ids]).toEqual([[FOUND, 'id-1']]);
    expect(log.records).toStrictEqual([
      {
        id: 'id-1',
        bytes: new Uint8Array([1, 2, 3]).buffer,
        type: 'image/jpeg',
        width: 960,
        height: 720,
        createdAt: 1000,
        credit: {
          title: 'Rendang Padang',
          author: 'Nama Studio',
          license: 'CC BY-SA 4.0',
          licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
          source: 'https://commons.wikimedia.org/wiki/File:Rendang_Padang.jpg',
        },
      },
    ]);
    expect(log.progress).toEqual([[1, 3], [2, 3], [3, 3]]);
  });
  it.each<[string, Options]>([
    ['does not decode', { imported: (nth) => (nth === 1 ? { ok: false, reason: 'decode' } : PHOTO) }],
    ['is refused by the store', { added: (nth) => nth !== 1 }],
    [
      'makes the store throw',
      {
        added: (nth) => {
          if (nth === 1) throw new Error('full');
          return true;
        },
      },
    ],
  ])('leaves out a picture that %s, and goes on', async (_, options) => {
    const { deps, log } = setUp(options);
    const ids = await fetchSharedPictures([FOUND, OTHER], deps);
    expect([...ids.keys()]).toEqual([OTHER]);
    expect(log.progress).toEqual([[1, 2], [2, 2]]);
  });
  it('downloads a file that is named twice once', async () => {
    const { deps, log } = setUp();
    const ids = await fetchSharedPictures([FOUND, FOUND], deps);
    expect([...ids]).toEqual([[FOUND, 'id-1']]);
    expect(downloadsOf(log)).toHaveLength(1);
    expect(log.records).toHaveLength(1);
    expect(log.progress).toEqual([[1, 2], [2, 2]]);
  });
  it('asks and stores nothing more once the player gives up', async () => {
    const { deps, log } = setUp({ stopped: ({ progress }) => progress.length >= 1 });
    const ids = await fetchSharedPictures([FOUND, OTHER], deps);
    expect([...ids]).toEqual([[FOUND, 'id-1']]);
    expect(log.asked).toHaveLength(2); // the lookup and one picture
    expect(log.records).toHaveLength(1);
    expect(log.progress).toEqual([[1, 2]]);
  });
  it('does not store a picture that arrives after the player gave up', async () => {
    const { deps, log } = setUp({ stopped: (seen) => downloadsOf(seen).length > 0 });
    expect(await fetchSharedPictures([FOUND, OTHER], deps)).toStrictEqual(new Map());
    expect(downloadsOf(log)).toHaveLength(1);
    expect(log.records).toEqual([]);
    expect(log.progress).toEqual([]);
  });
  it('sends no further lookup once the player gives up', async () => {
    const { deps, log } = setUp({ stopped: ({ asked }) => asked.length >= 1 });
    const files = Array.from({ length: 60 }, (_, i) => `Foto ${i}.jpg`);
    expect(await fetchSharedPictures(files, deps)).toStrictEqual(new Map());
    expect(log.asked).toHaveLength(1);
    expect(log.progress).toEqual([]);
  });
});
