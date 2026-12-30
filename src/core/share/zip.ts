// The ZIP archive a deck travels in. Only the one layout below is written and read: stored entries in a fixed order,
// back to back, without comments, extra fields or ZIP64. The reader takes the few numbers that can vary, writes what
// they should look like itself, and refuses anything that differs in a single byte.

export const DECK_FILE_MAX = 128 * 1024 * 1024; // bytes of a whole file
export const DECK_JSON_MAX = 1_048_576;
export const PHOTO_BYTES_MAX = 2 * 1024 * 1024;
export const ZIP_ENTRIES_MAX = 301;
export const ZIP_END_SIZE = 22;
export const MANIFEST_NAME = 'deck.json';

const LOCAL_SIGNATURE = 0x04034b50;
const DIRECTORY_SIGNATURE = 0x02014b50;
const END_SIGNATURE = 0x06054b50;
const LOCAL_SIZE = 30; // of a local header without its name
const DIRECTORY_SIZE = 46; // of a directory entry without its name
const NAME_SIZE = MANIFEST_NAME.length; // the names of the photos are as long
const VERSION = 10; // 1.0, enough for stored entries
const UTF8_NAMES = 0x0800;
const FIRST_DATE = 0x0021; // 1 January 1980, so that a file does not tell when it was made

/** `offset` is where the local header starts. */
export interface ZipEntry {
  name: string;
  offset: number;
  size: number;
  crc: number;
}

type EntryFacts = Omit<ZipEntry, 'offset'>;

export function photoName(index: number): string {
  return `p/${String(index).padStart(3, '0')}.jpg`;
}

/**
 * The local header of each entry in order, and the central directory with the end record. The file is header, bytes,
 * header, bytes, ..., tail.
 */
export function zipHeaders(entries: readonly EntryFacts[]): {
  locals: Uint8Array<ArrayBuffer>[];
  tail: Uint8Array<ArrayBuffer>;
} {
  const locals: Uint8Array<ArrayBuffer>[] = [];
  const directory: number[] = [];
  let offset = 0;
  for (const entry of entries) {
    const local = localHeader(entry);
    locals.push(local);
    directory.push(...directoryEntry({ ...entry, offset }));
    offset += local.length + entry.size;
  }
  const end = endRecord({ count: entries.length, offset, size: directory.length });
  return { locals, tail: Uint8Array.from([...directory, ...end]) };
}

/** Where the directory is, from the last ZIP_END_SIZE bytes of a file of `fileSize` bytes; null unless every check holds. */
export function readZipEnd(end: Uint8Array, fileSize: number): { count: number; offset: number; size: number } | null {
  if (end.length !== ZIP_END_SIZE || fileSize > DECK_FILE_MAX) return null;
  const view = viewOf(end);
  const found = { count: view.getUint16(10, true), offset: view.getUint32(16, true), size: view.getUint32(12, true) };
  if (!isSame(end, endRecord(found))) return null;
  if (found.count < 1 || found.count > ZIP_ENTRIES_MAX) return null;
  if (found.size !== (DIRECTORY_SIZE + NAME_SIZE) * found.count) return null;
  return found.offset + found.size === fileSize - ZIP_END_SIZE ? found : null;
}

/** The entries, from the directory's bytes; null unless every check holds. */
export function readZipDirectory(directory: Uint8Array, count: number, directoryOffset: number): ZipEntry[] | null {
  const view = viewOf(directory);
  const entries: ZipEntry[] = [];
  let at = 0;
  let offset = 0;
  for (let i = 0; i < count; i++) {
    if (at + DIRECTORY_SIZE > directory.length) return null;
    const name = i === 0 ? MANIFEST_NAME : photoName(i - 1);
    const entry = { name, offset, size: view.getUint32(at + 24, true), crc: view.getUint32(at + 16, true) };
    if (entry.size < 1 || entry.size > (i === 0 ? DECK_JSON_MAX : PHOTO_BYTES_MAX)) return null;
    const expected = directoryEntry(entry);
    if (!isSame(directory.subarray(at, at + expected.length), expected)) return null;
    entries.push(entry);
    at += expected.length;
    offset += localHeaderSize(entry) + entry.size;
  }
  return at === directory.length && offset === directoryOffset ? entries : null;
}

export function localHeaderSize(entry: ZipEntry): number {
  return LOCAL_SIZE + utf8(entry.name).length;
}

/** Whether the bytes of a local header say the same as the directory's entry. */
export function matchesLocalHeader(header: Uint8Array, entry: ZipEntry): boolean {
  return isSame(header, localHeader(entry));
}

export function isJpeg(bytes: Uint8Array): boolean {
  return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

function localHeader(entry: EntryFacts): Uint8Array<ArrayBuffer> {
  return Uint8Array.from([...u32(LOCAL_SIGNATURE), ...commonFields(entry), ...utf8(entry.name)]);
}

function directoryEntry(entry: ZipEntry): number[] {
  return [
    ...u32(DIRECTORY_SIGNATURE),
    ...u16(VERSION), // made by
    ...commonFields(entry),
    ...u16(0), // comment length
    ...u16(0), // disk
    ...u16(0), // internal attributes
    ...u32(0), // external attributes
    ...u32(entry.offset),
    ...utf8(entry.name),
  ];
}

/** The fields that a local header and a directory entry have in common. */
function commonFields({ name, size, crc }: EntryFacts): number[] {
  return [
    ...u16(VERSION), // needed to read it
    ...u16(UTF8_NAMES),
    ...u16(0), // method: stored
    ...u16(0), // time
    ...u16(FIRST_DATE),
    ...u32(crc),
    ...u32(size), // compressed
    ...u32(size),
    ...u16(utf8(name).length),
    ...u16(0), // extra length
  ];
}

function endRecord({ count, offset, size }: { count: number; offset: number; size: number }): number[] {
  return [
    ...u32(END_SIGNATURE),
    ...u16(0), // disk
    ...u16(0), // disk of the directory
    ...u16(count), // on this disk
    ...u16(count),
    ...u32(size),
    ...u32(offset),
    ...u16(0), // comment length
  ];
}

function u16(value: number): number[] {
  return [value & 0xff, (value >>> 8) & 0xff];
}

function u32(value: number): number[] {
  return [...u16(value), ...u16(value >>> 16)];
}

function utf8(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function viewOf(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
}

function isSame(bytes: Uint8Array, expected: ArrayLike<number>): boolean {
  return bytes.length === expected.length && bytes.every((byte, i) => byte === expected[i]);
}
