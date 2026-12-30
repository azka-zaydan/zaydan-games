import { describe, expect, it } from 'vitest';
import { crc32 } from './crc32';
import {
  DECK_FILE_MAX,
  DECK_JSON_MAX,
  MANIFEST_NAME,
  PHOTO_BYTES_MAX,
  ZIP_END_SIZE,
  ZIP_ENTRIES_MAX,
  isJpeg,
  localHeaderSize,
  matchesLocalHeader,
  photoName,
  readZipDirectory,
  readZipEnd,
  zipHeaders,
} from './zip';

const HELLO = new TextEncoder().encode('hello'); // CRC-32 0x3610A686
const JPEG = Uint8Array.of(0xff, 0xd8, 0xff); // CRC-32 0x253A4D65
const ENTRIES = [
  { name: MANIFEST_NAME, size: HELLO.length, crc: crc32(HELLO) },
  { name: photoName(0), size: JPEG.length, crc: crc32(JPEG) },
];

const join = (...parts: Uint8Array[]) => Uint8Array.from(parts.flatMap((part) => [...part]));
const hex = (...parts: string[]) => Uint8Array.from(Buffer.from(parts.join('').replaceAll(' ', ''), 'hex'));
/** A copy of `bytes` with `values` written from `at` on. */
const changed = (bytes: Uint8Array, at: number, ...values: number[]) => {
  const copy = bytes.slice();
  copy.set(values, at);
  return copy;
};

const { locals, tail } = zipHeaders(ENTRIES);
const FILE = join(locals[0], HELLO, locals[1], JPEG, tail);
const END = FILE.subarray(-ZIP_END_SIZE);
const DIRECTORY = tail.subarray(0, -ZIP_END_SIZE);
const DIRECTORY_OFFSET = FILE.length - tail.length;

describe('photoName', () => {
  it('counts from 000', () => {
    expect([0, 12, 299].map(photoName)).toEqual(['p/000.jpg', 'p/012.jpg', 'p/299.jpg']);
  });
});

describe('zipHeaders', () => {
  it('writes the local headers', () => {
    expect(locals).toEqual([
      hex('504b0304 0a00 0008 0000 0000 2100 86a61036 05000000 05000000 0900 0000', '6465636b2e6a736f6e'),
      hex('504b0304 0a00 0008 0000 0000 2100 654d3a25 03000000 03000000 0900 0000', '702f3030302e6a7067'),
    ]);
  });
  it('writes the directory and the end record', () => {
    expect(tail).toEqual(
      hex(
        '504b0102 0a00 0a00 0008 0000 0000 2100 86a61036 05000000 05000000 0900 0000 0000 0000 0000 00000000 00000000',
        '6465636b2e6a736f6e',
        '504b0102 0a00 0a00 0008 0000 0000 2100 654d3a25 03000000 03000000 0900 0000 0000 0000 0000 00000000 2c000000',
        '702f3030302e6a7067',
        '504b0506 0000 0000 0200 0200 6e000000 56000000 0000',
      ),
    );
  });
  it('writes a file that the reader takes', () => {
    const end = readZipEnd(END, FILE.length);
    expect(end).toEqual({ count: 2, offset: 86, size: 110 });
    const entries = readZipDirectory(DIRECTORY, 2, 86);
    expect(entries).toEqual([
      { ...ENTRIES[0], offset: 0 },
      { ...ENTRIES[1], offset: 44 },
    ]);
    for (const entry of entries ?? []) {
      const header = FILE.subarray(entry.offset, entry.offset + localHeaderSize(entry));
      expect(matchesLocalHeader(header, entry)).toBe(true);
    }
  });
});

describe('readZipEnd', () => {
  /** An end record that is right for a file of `offset + size + ZIP_END_SIZE` bytes. */
  const endOf = (count: number, size: number, offset: number) => {
    const end = END.slice();
    const view = new DataView(end.buffer);
    view.setUint16(8, count, true);
    view.setUint16(10, count, true);
    view.setUint32(12, size, true);
    view.setUint32(16, offset, true);
    return end;
  };
  const read = (count: number, size: number, offset: number) =>
    readZipEnd(endOf(count, size, offset), offset + size + ZIP_END_SIZE);

  it.each([
    ['another signature', 0, [0x51]],
    ['a disk number', 4, [1]],
    ['a directory on another disk', 6, [1]],
    ['a lower count on this disk', 8, [1]],
    ['a lower count in total', 10, [1]],
    ['a directory that is longer than the file says', 12, [0x6f]],
    ['a directory that starts elsewhere', 16, [0x55]],
    ['a comment', 20, [1]],
  ])('refuses %s', (_, at, values) => {
    expect(readZipEnd(changed(END, at, ...values), FILE.length)).toBeNull();
  });
  it('refuses a file that is too short or longer than its parts', () => {
    expect(readZipEnd(END, ZIP_END_SIZE - 1)).toBeNull();
    expect(readZipEnd(END, FILE.length + 1)).toBeNull();
  });
  it('refuses fewer or more bytes than an end record has', () => {
    expect(readZipEnd(END.subarray(1), FILE.length)).toBeNull();
    expect(readZipEnd(FILE.subarray(-ZIP_END_SIZE - 1), FILE.length)).toBeNull();
    expect(readZipEnd(join(END, Uint8Array.of(0)), FILE.length)).toBeNull();
  });
  it('takes a file up to the maximum size and no larger', () => {
    const offset = DECK_FILE_MAX - ZIP_END_SIZE - 55;
    expect(read(1, 55, offset)).toEqual({ count: 1, size: 55, offset });
    expect(read(1, 55, offset + 1)).toBeNull();
  });
  it('takes 1 entry up to the maximum number', () => {
    const size = 55 * ZIP_ENTRIES_MAX;
    expect(read(0, 0, 0)).toBeNull();
    expect(read(1, 55, 0)).toEqual({ count: 1, size: 55, offset: 0 });
    expect(read(ZIP_ENTRIES_MAX, size, 0)).toEqual({ count: ZIP_ENTRIES_MAX, size, offset: 0 });
    expect(read(ZIP_ENTRIES_MAX + 1, size + 55, 0)).toBeNull();
  });
  it('refuses a directory of another size than its entries take', () => {
    expect(read(2, 110, 0)).not.toBeNull();
    expect(read(2, 109, 0)).toBeNull();
    expect(read(2, 111, 0)).toBeNull();
  });
});

describe('readZipDirectory', () => {
  const SECOND = 55; // where the entry of the photo starts
  /** Reads the directory that `zipHeaders` writes for `entries`. */
  const readFor = (...entries: { name: string; size: number }[]) => {
    const { locals, tail } = zipHeaders(entries.map((entry) => ({ ...entry, crc: 0 })));
    const offset = entries.reduce((sum, { size }, i) => sum + locals[i].length + size, 0);
    return readZipDirectory(tail.subarray(0, -ZIP_END_SIZE), entries.length, offset);
  };
  const json = { name: MANIFEST_NAME, size: 5 };

  it.each([
    ['another signature', 0, [0x51]],
    ['another version made by', 4, [20]],
    ['another version needed', 6, [20]],
    ['other flags', 8, [1]],
    ['a compressed entry', 10, [8]],
    ['a time', 12, [1]],
    ['another date', 14, [0x22]],
    ['a compressed size that differs', 20, [4]],
    ['a size that differs', 24, [4]],
    ['another length of the name', 28, [8]],
    ['an extra field', 30, [1]],
    ['a comment', 32, [1]],
    ['a disk number', 34, [1]],
    ['internal attributes', 36, [1]],
    ['external attributes', 38, [1]],
    ['external attributes in the last byte', 41, [1]],
    ['another name', 46, [0x2e]],
  ])('refuses %s', (_, at, values) => {
    expect(readZipDirectory(changed(DIRECTORY, at, ...values), 2, DIRECTORY_OFFSET)).toBeNull();
    expect(readZipDirectory(changed(DIRECTORY, SECOND + at, ...values), 2, DIRECTORY_OFFSET)).toBeNull();
  });
  it('refuses a first entry that is not at the start', () => {
    expect(readZipDirectory(changed(DIRECTORY, 42, 1), 2, DIRECTORY_OFFSET)).toBeNull();
  });
  it.each([43, 45])('refuses an entry at %i, which is not where the one before it ends', (offset) => {
    expect(readZipDirectory(changed(DIRECTORY, SECOND + 42, offset), 2, DIRECTORY_OFFSET)).toBeNull();
  });
  it.each([-1, 1])('refuses entries that end %i bytes from the directory', (gap) => {
    expect(readZipDirectory(DIRECTORY, 2, DIRECTORY_OFFSET - gap)).toBeNull();
  });
  it('refuses bytes left over or missing', () => {
    expect(readZipDirectory(join(DIRECTORY, Uint8Array.of(0)), 2, DIRECTORY_OFFSET)).toBeNull();
    expect(readZipDirectory(DIRECTORY.subarray(0, -1), 2, DIRECTORY_OFFSET)).toBeNull();
    expect(readZipDirectory(DIRECTORY.subarray(0, SECOND + 10), 2, DIRECTORY_OFFSET)).toBeNull();
    expect(readZipDirectory(DIRECTORY, 3, DIRECTORY_OFFSET)).toBeNull();
    expect(readZipDirectory(DIRECTORY, 1, 44)).toBeNull();
  });
  it('refuses names out of their order', () => {
    expect(readFor(json, { name: photoName(0), size: 1 }, { name: photoName(1), size: 1 })).toHaveLength(3);
    expect(readFor(json, { name: photoName(1), size: 1 })).toBeNull();
    expect(readFor(json, { name: photoName(0), size: 1 }, { name: photoName(0), size: 1 })).toBeNull();
    expect(readFor({ name: photoName(0), size: 1 }, json)).toBeNull();
  });
  it('takes a manifest of 1 byte up to the maximum', () => {
    expect(readFor({ name: MANIFEST_NAME, size: 0 })).toBeNull();
    expect(readFor({ name: MANIFEST_NAME, size: DECK_JSON_MAX })).toHaveLength(1);
    expect(readFor({ name: MANIFEST_NAME, size: DECK_JSON_MAX + 1 })).toBeNull();
  });
  it('takes a photo of 1 byte up to the maximum', () => {
    expect(readFor(json, { name: photoName(0), size: 0 })).toBeNull();
    expect(readFor(json, { name: photoName(0), size: PHOTO_BYTES_MAX })).toHaveLength(2);
    expect(readFor(json, { name: photoName(0), size: PHOTO_BYTES_MAX + 1 })).toBeNull();
  });
});

describe('matchesLocalHeader', () => {
  const entry = { ...ENTRIES[1], offset: 44 };

  it.each([
    ['signature', 0],
    ['version', 4],
    ['flags', 6],
    ['method', 8],
    ['time', 10],
    ['date', 12],
    ['checksum', 14],
    ['compressed size', 18],
    ['size', 22],
    ['length of the name', 26],
    ['length of the extra field', 28],
    ['name', 30],
  ])('refuses another %s', (_, at) => {
    expect(matchesLocalHeader(changed(locals[1], at, locals[1][at] ^ 1), entry)).toBe(false);
  });
  it('refuses a header that is cut off or goes on', () => {
    expect(matchesLocalHeader(locals[1].subarray(0, -1), entry)).toBe(false);
    expect(matchesLocalHeader(join(locals[1], Uint8Array.of(0)), entry)).toBe(false);
  });
});

describe('isJpeg', () => {
  it('goes by the first three bytes', () => {
    expect(isJpeg(Uint8Array.of(0xff, 0xd8, 0xff, 0xe0))).toBe(true);
    expect(isJpeg(Uint8Array.of(0xff, 0xd8))).toBe(false);
    expect(isJpeg(Uint8Array.of(0x89, 0x50, 0x4e, 0x47))).toBe(false);
    expect(isJpeg(new Uint8Array())).toBe(false);
  });
});
