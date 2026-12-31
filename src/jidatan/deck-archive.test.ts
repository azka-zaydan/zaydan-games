import { describe, expect, it, vi } from 'vitest';
import { newDeck } from '../core/deck/edit';
import type { Card, Deck } from '../core/deck/types';
import type { Credit, MediaRecord } from '../core/media/types';
import { crc32 } from '../core/share/crc32';
import { decodeFileDeck, encodeFileDeck, type FileDeck } from '../core/share/deck-file';
import {
  DECK_FILE_MAX,
  PHOTO_BYTES_MAX,
  ZIP_END_SIZE,
  localHeaderSize,
  matchesLocalHeader,
  readZipDirectory,
  readZipEnd,
  zipHeaders,
} from '../core/share/zip';
import { deepFreeze } from '../core/test-support';
import {
  openDeckFile,
  storeFilePhotos,
  writeDeckFile,
  type PickedFile,
  type ReadDeps,
  type WriteDeps,
  type WrittenFile,
} from './deck-archive';

const credit: Credit = {
  title: 'Rendang',
  author: 'Budi S.',
  license: 'CC BY-SA 4.0',
  source: 'https://commons.wikimedia.org/wiki/File:Rendang.jpg',
};

const deckOf = (cards: readonly Card[]): Deck =>
  deepFreeze({ ...newDeck('deck:a', 'Jajan Pasar', 'peragain', 1), cards });
const photoCard = (text: string, mediaId: string): Card => ({ id: text, text, media: { kind: 'photo', mediaId } });
const wikiCard = (text: string, mediaId: string): Card => ({ id: text, text, media: { kind: 'wiki', mediaId } });

/** Bytes that start like a JPEG, other ones for each `seed`. */
const picture = (seed: number, size = 50): Uint8Array<ArrayBuffer> =>
  Uint8Array.from({ length: size }, (_, i) => [0xff, 0xd8, 0xff][i] ?? (i * 31 + seed) % 256);
const recordOf = (id: string, bytes: Uint8Array<ArrayBuffer>, over: Partial<MediaRecord> = {}): MediaRecord => ({
  id,
  bytes: bytes.buffer,
  type: 'image/jpeg',
  width: 60,
  height: 40,
  createdAt: 1,
  ...over,
});

function setUp(...records: MediaRecord[]) {
  return {
    load: vi.fn<WriteDeps<Uint8Array>['load']>(async (id) => records.find((record) => record.id === id) ?? null),
    keep: (bytes: Uint8Array) => bytes,
    onProgress: vi.fn<WriteDeps<Uint8Array>['onProgress']>(),
  };
}

function joined(parts: readonly Uint8Array[]): Uint8Array {
  return new Uint8Array(Buffer.concat(parts));
}

/** The deck and the pictures of a written file, read the way a receiver does. */
function open(written: WrittenFile<Uint8Array>): { packed: FileDeck; pictures: Uint8Array[] } {
  if (!written.ok) throw new Error(written.reason);
  const file = joined(written.parts);
  expect(written.size).toBe(file.length);
  const end = readZipEnd(file.subarray(-ZIP_END_SIZE), file.length);
  const entries = end && readZipDirectory(file.subarray(end.offset, end.offset + end.size), end.count, end.offset);
  const [manifest, ...pictures] = (entries ?? []).map((entry) => {
    const start = entry.offset + localHeaderSize(entry);
    expect(matchesLocalHeader(file.subarray(entry.offset, start), entry)).toBe(true);
    const bytes = file.slice(start, start + entry.size);
    expect(crc32(bytes)).toBe(entry.crc);
    return bytes;
  });
  const names = (entries ?? []).slice(1).map(({ name }) => name);
  const packed = decodeFileDeck(new TextDecoder().decode(manifest), names);
  if (!packed) throw new Error('no deck');
  return { packed, pictures };
}

describe('writeDeckFile', () => {
  it('writes a file that a receiver can read, with the pictures unchanged', async () => {
    const [photo, wiki] = [picture(1), picture(2, 70)];
    const deps = setUp(recordOf('m1', photo), recordOf('m2', wiki, { credit }));
    const cards = [{ id: 'a', text: 'cilok', author: 'Budi' }, photoCard('kucing', 'm1'), wikiCard('rendang', 'm2')];
    const written = await writeDeckFile(deckOf([...cards, { id: 'b', text: 'kuda' }]), deps);
    expect(written).toMatchObject({ ok: true, name: 'jidatan-jajan-pasar.zip', left: 0, merged: 0 });
    expect(open(written)).toEqual({
      packed: {
        name: 'Jajan Pasar',
        style: 'peragain',
        cards: [
          { text: 'cilok' },
          { text: 'kucing', media: { kind: 'photo', file: 'p/000.jpg' } },
          { text: 'rendang', media: { kind: 'wiki', file: 'p/001.jpg', credit } },
          { text: 'kuda' },
        ],
      },
      pictures: [photo, wiki],
    });
  });

  it('says how many cards stay behind because each text goes in once', async () => {
    const cards = ['cilok', 'Monas', 'monas'].map((text, i) => ({ id: `${i}`, text, author: `pemain ${i}` }));
    const written = await writeDeckFile(deckOf(cards), setUp());
    expect(written).toMatchObject({ ok: true, merged: 1 });
    expect(open(written).packed.cards).toEqual([{ text: 'cilok' }, { text: 'Monas' }]);
  });

  it('fails when no card shows anything, as for a deck without cards', async () => {
    const failed = { ok: false, reason: 'failed' };
    expect(await writeDeckFile(deckOf([photoCard('\u202e', 'm1')]), setUp(recordOf('m1', picture(1))))).toEqual(failed);
    expect(await writeDeckFile(deckOf([]), setUp())).toEqual(failed);
  });

  it('brings families and flags over as they are', async () => {
    const texts = ['\u{1F468}\u200d\u{1F469}\u200d\u{1F467}', '\u{1F3F3}\ufe0f\u200d\u{1F308}', '\u{1F1EE}\u{1F1E9}'];
    const written = await writeDeckFile(deckOf(texts.map((text, i) => ({ id: `${i}`, text }))), setUp());
    expect(open(written).packed.cards).toEqual(texts.map((text) => ({ text })));
  });

  it('reads each picture once, one after another, and tells how far it is', async () => {
    const deps = setUp();
    let loading = 0;
    deps.load.mockImplementation(async (id) => {
      loading += 1;
      expect(loading).toBe(1);
      await new Promise((resolve) => setImmediate(resolve));
      loading -= 1;
      return recordOf(id, picture(1));
    });
    const written = await writeDeckFile(
      deckOf([photoCard('a', 'm1'), photoCard('b', 'm2'), photoCard('c', 'm1'), photoCard('d', 'm3')]),
      deps,
    );
    expect(open(written).pictures).toHaveLength(3);
    expect(deps.load.mock.calls).toEqual([['m1'], ['m2'], ['m3']]);
    expect(deps.onProgress.mock.calls).toEqual([[1, 3], [2, 3], [3, 3]]);
  });

  it('gives each picture that goes in away before it reads the next, and holds what it got for it', async () => {
    const log: string[] = [];
    const deps = setUp();
    const written = await writeDeckFile(deckOf(['m1', 'm2', 'm3'].map((id) => photoCard(id, id))), {
      ...deps,
      load: async (id) => {
        log.push(`load ${id}`);
        return id === 'm2' ? null : recordOf(id, picture(Number(id.slice(1))));
      },
      keep: (bytes) => {
        const kept = `kept ${bytes[3] === picture(1)[3] ? 'm1' : 'm3'}`;
        log.push(kept);
        return kept;
      },
    });
    expect(log).toEqual(['load m1', 'kept m1', 'load m2', 'load m3', 'kept m3']);
    if (!written.ok) throw new Error(written.reason);
    expect(written.parts.filter((part) => typeof part === 'string')).toEqual(['kept m1', 'kept m3']);
    const others = written.parts.flatMap((part) => (typeof part === 'string' ? [] : [part.length]));
    expect(written.parts).toHaveLength(7); // header and manifest, header and picture twice, the tail
    expect(written.size).toBe(others.reduce((sum, length) => sum + length, 0) + 2 * picture(1).length);
  });

  it.each([
    ['is gone', []],
    ['is no JPEG', [recordOf('m1', picture(1), { type: 'image/png' })]],
    ['only says that it is a JPEG', [recordOf('m1', Uint8Array.of(1, 2, 3))]],
    ['is too large', [recordOf('m1', picture(1, PHOTO_BYTES_MAX + 1))]],
  ])('leaves a picture behind that %s, and keeps its card', async (_, records) => {
    const kept = picture(2);
    const deps = setUp(...records, recordOf('m2', kept));
    const written = await writeDeckFile(deckOf([photoCard('kucing', 'm1'), photoCard('anjing', 'm2')]), deps);
    expect(written).toMatchObject({ left: 1 });
    const { packed, pictures } = open(written);
    expect(packed.cards).toEqual([{ text: 'kucing' }, { text: 'anjing', media: { kind: 'photo', file: 'p/000.jpg' } }]);
    expect(pictures).toEqual([kept]);
  });

  it('takes only the pictures that are used when several cards have the same text', async () => {
    const cards = [
      photoCard('a', 'm1'),
      { ...photoCard('b', 'm2'), text: 'a' },
      photoCard('c', 'm3'),
      { ...photoCard('d', 'm1'), text: 'c' },
    ];
    const deps = setUp(recordOf('m1', picture(1)), recordOf('m2', picture(2)), recordOf('m3', picture(3)));
    const written = await writeDeckFile(deckOf(cards), deps);
    expect(open(written).pictures).toEqual([picture(1), picture(3)]);
  });

  it('refuses a file past the maximum, and takes one right at it', async () => {
    const deck = deckOf([photoCard('a', 'm1'), photoCard('b', 'm2')]);
    const deps = setUp(recordOf('m1', picture(1)), recordOf('m2', picture(2)));
    const whole = await writeDeckFile(deck, deps, DECK_FILE_MAX);
    if (!whole.ok) throw new Error(whole.reason);
    expect(await writeDeckFile(deck, deps, whole.size)).toMatchObject({ ok: true });
    expect(await writeDeckFile(deck, deps, whole.size - 1)).toEqual({ ok: false, reason: 'too-big' });
  });

  it('stops reading once the pictures alone are too big', async () => {
    const deps = setUp(recordOf('m1', picture(1)), recordOf('m2', picture(2)), recordOf('m3', picture(3)));
    const deck = deckOf([photoCard('a', 'm1'), photoCard('b', 'm2'), photoCard('c', 'm3')]);
    expect(await writeDeckFile(deck, deps, 99)).toEqual({ ok: false, reason: 'too-big' });
    expect(deps.load).toHaveBeenCalledTimes(2);
  });

  it('refuses a manifest that a receiver would not read', async () => {
    const text = '😀'.repeat(200);
    const licenseUrl = 'https://creativecommons.org/'.padEnd(2048, 'a');
    const long: Credit = { ...credit, title: text, author: text, license: text, licenseUrl };
    const cards = Array.from({ length: 300 }, (_, i) => wikiCard(`kartu ${i}`, 'm1'));
    const deps = setUp(recordOf('m1', picture(1), { credit: long }));
    expect(await writeDeckFile(deckOf(cards.slice(0, 200)), deps)).toMatchObject({ ok: true });
    expect(await writeDeckFile(deckOf(cards), deps)).toEqual({ ok: false, reason: 'too-big' });
  });

  it('answers that it failed when a picture cannot be asked for', async () => {
    const deps = setUp();
    deps.load.mockRejectedValue(new Error('storage'));
    expect(await writeDeckFile(deckOf([photoCard('a', 'm1')]), deps)).toEqual({ ok: false, reason: 'failed' });
  });
});

/** A file of these bytes, as the browser gives it. */
function picked(bytes: Uint8Array) {
  return {
    size: bytes.length,
    read: vi.fn<PickedFile['read']>(async (start, end) => bytes.subarray(start, end)),
  };
}

/** A whole archive around these contents, with every size and CRC right. */
function archive(manifest: string | Uint8Array, ...pictures: Uint8Array[]): Uint8Array {
  const contents = [typeof manifest === 'string' ? new TextEncoder().encode(manifest) : manifest, ...pictures];
  const { locals, tail } = zipHeaders(
    contents.map((bytes, i) => ({
      name: i === 0 ? 'deck.json' : `p/00${i - 1}.jpg`,
      size: bytes.length,
      crc: crc32(bytes),
    })),
  );
  return joined([...locals.flatMap((local, i) => [local, contents[i] ?? new Uint8Array()]), tail]);
}

const PHOTO = picture(1);
const WIKI = picture(2, 70);
const PACKED: FileDeck = deepFreeze({
  name: 'Jajan Pasar',
  style: 'peragain',
  cards: [
    { text: 'kucing', media: { kind: 'photo', file: 'p/000.jpg' } },
    { text: 'rendang', media: { kind: 'wiki', file: 'p/001.jpg', credit } },
    { text: 'cilok' },
  ],
});

/** A file with a photo from the gallery and one from Wikipedia, made by the writer. */
async function exported(): Promise<Uint8Array> {
  const deps = setUp(recordOf('m1', PHOTO), recordOf('m2', WIKI, { credit }));
  const cards = [photoCard('kucing', 'm1'), wikiCard('rendang', 'm2'), { id: 'c', text: 'cilok' }];
  const written = await writeDeckFile(deckOf(cards), deps);
  if (!written.ok) throw new Error(written.reason);
  return joined(written.parts);
}

/** The bytes with the one at `at` changed. */
const changed = (bytes: Uint8Array, at: number) => bytes.map((byte, i) => (i === at ? byte ^ 1 : byte));

describe('openDeckFile', () => {
  it('opens what the writer makes, without reading the pictures', async () => {
    const bytes = await exported();
    const file = picked(bytes);
    const opened = await openDeckFile(file);
    expect(opened).toMatchObject({ ok: true, packed: PACKED });
    if (!opened.ok) throw new Error(opened.reason);
    expect(opened.entries.map(({ name, size }) => [name, size])).toEqual([
      ['deck.json', expect.any(Number)],
      ['p/000.jpg', PHOTO.length],
      ['p/001.jpg', WIKI.length],
    ]);
    const read = file.read.mock.calls.reduce((sum, [start, end]) => sum + end - start, 0);
    expect(read).toBeLessThanOrEqual(bytes.length - PHOTO.length - WIKI.length);
  });

  it('opens a file that was saved while some invisible characters still told texts apart', async () => {
    const manifest =
      '{"format":"jidatan-deck","version":1,"name":"\u202e","style":"jelasin","cards":[{"text":"Monas"},' +
      '{"text":"\u2068Monas\u2069","media":{"kind":"photo","file":"p/000.jpg"}},{"text":"\u202e"}]}';
    expect(await openDeckFile(picked(archive(manifest, PHOTO)))).toMatchObject({
      ok: true,
      packed: {
        name: '\u202e',
        cards: [
          { text: 'Monas' },
          { text: '\u2068Monas\u2069', media: { kind: 'photo', file: 'p/000.jpg' } },
          { text: '\u202e' },
        ],
      },
    });
  });

  it('reads nothing of a file that is too big', async () => {
    const file = { ...picked(new Uint8Array()), size: DECK_FILE_MAX + 1 };
    expect(await openDeckFile(file)).toEqual({ ok: false, reason: 'too-big' });
    expect(file.read).not.toHaveBeenCalled();
  });

  it('refuses anything that the writer does not make', async () => {
    const bytes = await exported();
    const json = encodeFileDeck(PACKED);
    expect(await openDeckFile(picked(archive(json, PHOTO, WIKI)))).toMatchObject({ ok: true }); // as made here
    const files: Record<string, Uint8Array> = {
      'an empty file': new Uint8Array(),
      '21 bytes': bytes.slice(-21),
      'a changed manifest': changed(bytes, 60),
      'a changed local header': changed(bytes, 0),
      'a changed directory': changed(bytes, bytes.length - ZIP_END_SIZE - 1),
      'a byte behind': joined([bytes, Uint8Array.of(0)]),
      'a byte in front': joined([Uint8Array.of(0), bytes]),
      'a picture that the archive lacks': archive(json, PHOTO),
      'a picture that no card uses': archive(json, PHOTO, WIKI, picture(3)),
      'a byte order mark': archive(`\uFEFF${json}`, PHOTO, WIKI),
      'bytes that are no UTF-8': archive(
        new Uint8Array(Buffer.from(json.replace('cilok', 'cil\u00FFk'), 'latin1')),
        PHOTO,
        WIKI,
      ),
      'a text file': new TextEncoder().encode('ini cuma catatan belanja, bukan deck. '.repeat(10)),
    };
    for (const [what, content] of Object.entries(files)) {
      expect(await openDeckFile(picked(content)), what).toEqual({ ok: false, reason: 'not-deck' });
    }
  });

  it('says when the file cannot be read, wherever that happens', async () => {
    const bytes = await exported();
    for (const works of [0, 1, 2]) {
      const file = picked(bytes);
      for (let i = 0; i < works; i++) file.read.mockImplementationOnce(async (start, end) => bytes.subarray(start, end));
      file.read.mockRejectedValue(new Error('NotReadableError'));
      expect(await openDeckFile(file)).toEqual({ ok: false, reason: 'unreadable' });
    }
  });
});

describe('storeFilePhotos', () => {
  function readDeps() {
    let ids = 0;
    return {
      measure: vi.fn<ReadDeps['measure']>(async (bytes) => ({ width: bytes.length, height: 40 })),
      add: vi.fn<ReadDeps['add']>(async () => true),
      newId: () => `new${++ids}`,
      now: () => 7,
      onProgress: vi.fn<ReadDeps['onProgress']>(),
      stopped: vi.fn<ReadDeps['stopped']>(() => false),
    };
  }

  async function opened(bytes: Uint8Array) {
    const file = picked(bytes);
    const result = await openDeckFile(file);
    if (!result.ok) throw new Error(result.reason);
    return { file, result };
  }

  it('stores each picture with its measured size, and the credit of one from Wikipedia', async () => {
    const { file, result } = await opened(await exported());
    const deps = readDeps();
    let adding = 0;
    deps.add.mockImplementation(async () => {
      adding += 1;
      expect(adding).toBe(1);
      await new Promise((resolve) => setImmediate(resolve));
      adding -= 1;
      return true;
    });
    expect(await storeFilePhotos(file, result, deps)).toEqual({
      ok: true,
      stored: new Map([
        ['p/000.jpg', 'new1'],
        ['p/001.jpg', 'new2'],
      ]),
    });
    const common = { type: 'image/jpeg', height: 40, createdAt: 7 };
    expect(deps.add.mock.calls).toEqual([
      [{ ...common, id: 'new1', bytes: PHOTO.buffer, width: PHOTO.length }],
      [{ ...common, id: 'new2', bytes: WIKI.buffer, width: WIKI.length, credit }],
    ]);
    expect(deps.onProgress.mock.calls).toEqual([[1, 2], [2, 2]]);
  });

  it('has nothing to do for a deck without pictures', async () => {
    const { file, result } = await opened(archive(encodeFileDeck({ ...PACKED, cards: [{ text: 'cilok' }] })));
    expect(await storeFilePhotos(file, result, readDeps())).toEqual({ ok: true, stored: new Map() });
  });

  it('ends at a picture that was changed', async () => {
    const bytes = await exported();
    const { result } = await opened(bytes);
    const second = result.entries[2]?.offset ?? NaN;
    // Its last byte, and its local header.
    for (const at of [second + 39 + WIKI.length - 1, second]) {
      const damaged = await opened(changed(bytes, at));
      expect(await storeFilePhotos(damaged.file, damaged.result, readDeps())).toEqual({
        ok: false,
        reason: 'photo',
        added: ['new1'],
      });
    }
  });

  it('ends at a picture that is no JPEG', async () => {
    const { file, result } = await opened(archive(encodeFileDeck(PACKED), PHOTO, Uint8Array.of(1, 2, 3, 4)));
    const deps = readDeps();
    expect(await storeFilePhotos(file, result, deps)).toEqual({ ok: false, reason: 'photo', added: ['new1'] });
    expect(deps.measure).toHaveBeenCalledTimes(1);
  });

  it('ends at a picture that cannot be measured', async () => {
    const { file, result } = await opened(await exported());
    const deps = readDeps();
    deps.measure.mockResolvedValue(null);
    expect(await storeFilePhotos(file, result, deps)).toEqual({ ok: false, reason: 'photo', added: [] });
    expect(deps.add).not.toHaveBeenCalled();
  });

  it('ends when storage refuses a picture', async () => {
    const { file, result } = await opened(await exported());
    const deps = readDeps();
    deps.add.mockResolvedValueOnce(true).mockResolvedValue(false);
    expect(await storeFilePhotos(file, result, deps)).toEqual({ ok: false, reason: 'save', added: ['new1'] });
  });

  it('ends when the file cannot be read any more', async () => {
    const { file, result } = await opened(await exported());
    file.read.mockRejectedValue(new Error('NotReadableError'));
    expect(await storeFilePhotos(file, result, readDeps())).toEqual({ ok: false, reason: 'unreadable', added: [] });
  });

  it('reads no further once it was stopped', async () => {
    const { file, result } = await opened(await exported());
    const deps = readDeps();
    deps.stopped.mockReturnValueOnce(false).mockReturnValue(true);
    file.read.mockClear();
    expect(await storeFilePhotos(file, result, deps)).toEqual({ ok: false, reason: 'stopped', added: ['new1'] });
    expect(file.read).toHaveBeenCalledTimes(1);
  });
});
