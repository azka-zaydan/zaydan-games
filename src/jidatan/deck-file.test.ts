import { describe, expect, it, vi } from 'vitest';
import { newDeck } from '../core/deck/edit';
import type { Card, Deck } from '../core/deck/types';
import type { Credit, MediaRecord } from '../core/media/types';
import { crc32 } from '../core/share/crc32';
import { decodeFileDeck, type FileDeck } from '../core/share/deck-file';
import {
  DECK_FILE_MAX,
  PHOTO_BYTES_MAX,
  ZIP_END_SIZE,
  localHeaderSize,
  matchesLocalHeader,
  readZipDirectory,
  readZipEnd,
} from '../core/share/zip';
import { deepFreeze } from '../core/test-support';
import { writeDeckFile, type WriteDeps, type WrittenFile } from './deck-file';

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
    expect(written).toMatchObject({ ok: true, name: 'jidatan-jajan-pasar.zip', left: 0 });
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
