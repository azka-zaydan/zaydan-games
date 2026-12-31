// Turns a deck into one file that also holds its stored pictures, and such a file back into a deck. Storage arrives
// through `WriteDeps` and `ReadDeps`. A file to read was made by a stranger, so each part of it is checked before it
// is used.
import type { Deck } from '../core/deck/types';
import { mediaIds } from '../core/media/refs';
import type { Credit, MediaRecord } from '../core/media/types';
import { crc32 } from '../core/share/crc32';
import { decodeFileDeck, deckFileName, encodeFileDeck, packDeck, type FileDeck } from '../core/share/deck-file';
import {
  DECK_FILE_MAX,
  DECK_JSON_MAX,
  MANIFEST_NAME,
  ZIP_END_SIZE,
  isJpeg,
  localHeaderSize,
  matchesLocalHeader,
  readZipDirectory,
  readZipEnd,
  zipHeaders,
  type ZipEntry,
} from '../core/share/zip';

type Bytes = Uint8Array<ArrayBuffer>;

/** `P` is what holds a picture until the file is made. */
export interface WriteDeps<P> {
  load(mediaId: string): Promise<MediaRecord | null>;
  keep(bytes: Bytes): P; // for a picture that goes in; its bytes are let go of right after
  onProgress(done: number, total: number): void; // pictures read
}

export type WrittenFile<P> =
  | { ok: true; name: string; parts: (Bytes | P)[]; size: number; left: number; merged: number } // parts in file order
  | { ok: false; reason: 'too-big' | 'failed' };

interface Content<P> {
  part: P;
  size: number;
  crc: number;
}

/**
 * Never rejects. Reads one picture at a time. A picture that is not `image/jpeg` or cannot be loaded stays behind and
 * counts in `left`. `merged` counts the cards that stay behind because another one has their
 * text.
 */
export async function writeDeckFile<P>(
  deck: Deck,
  deps: WriteDeps<P>,
  max = DECK_FILE_MAX,
): Promise<WrittenFile<P>> {
  try {
    const stored = new Map<string, { size: number; credit?: Credit }>();
    const held = new Map<string, Content<P>>(); // the pictures that go in, by media id
    let heldSize = 0;
    const ids = mediaIds(deck);
    for (const [index, id] of ids.entries()) {
      const record = await deps.load(id);
      const bytes = record && jpegBytes(record);
      if (bytes) {
        stored.set(id, { size: bytes.length, credit: record.credit });
        // Pictures are read in the order of the cards, so one that is not used by now is not used later either.
        if (packDeck(deck, stored).photos.some(({ mediaId }) => mediaId === id)) {
          const crc = crc32(bytes);
          held.set(id, { part: deps.keep(bytes), size: bytes.length, crc });
          heldSize += bytes.length;
          if (heldSize > max) return { ok: false, reason: 'too-big' }; // before the rest fills the memory
        }
      }
      deps.onProgress(index + 1, ids.length);
    }

    const { packed, photos, left, merged } = packDeck(deck, stored);
    const manifest = new TextEncoder().encode(encodeFileDeck(packed));
    if (manifest.length > DECK_JSON_MAX) return { ok: false, reason: 'too-big' };
    const entries: (Content<Bytes | P> & { name: string })[] = [
      { name: MANIFEST_NAME, part: manifest, size: manifest.length, crc: crc32(manifest) },
    ];
    for (const { mediaId, name } of photos) {
      const content = held.get(mediaId);
      if (!content) throw new Error(`nothing kept for ${name}`);
      entries.push({ name, ...content });
    }

    const { locals, tail } = zipHeaders(entries);
    const parts = [...locals.flatMap((local, i) => [local, entries[i].part]), tail];
    const size = locals.reduce((sum, local, i) => sum + local.length + entries[i].size, tail.length);
    if (size > max) return { ok: false, reason: 'too-big' };
    return { ok: true, name: deckFileName(deck.name), parts, size, left, merged };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}

/** The bytes of a picture, not copied; null when it is no JPEG, for which a receiver would refuse the whole file. */
function jpegBytes({ type, bytes }: MediaRecord): Bytes | null {
  const view = new Uint8Array(bytes);
  return type === 'image/jpeg' && isJpeg(view) ? view : null;
}

export interface PickedFile {
  size: number;
  read(start: number, end: number): Promise<Uint8Array>; // rejects when the file cannot be read
}

export type OpenedFile =
  | { ok: true; packed: FileDeck; entries: readonly ZipEntry[] }
  | { ok: false; reason: 'too-big' | 'not-deck' | 'unreadable' };

/** Reads the end record, the directory and the manifest, and checks each. Never rejects. `unreadable` when `read` rejects. */
export async function openDeckFile(file: PickedFile): Promise<OpenedFile> {
  const { size } = file;
  if (size > DECK_FILE_MAX) return { ok: false, reason: 'too-big' };
  if (size < ZIP_END_SIZE) return { ok: false, reason: 'not-deck' };
  const endBytes = await readRange(file, size - ZIP_END_SIZE, size);
  if (!endBytes) return { ok: false, reason: 'unreadable' };
  const end = readZipEnd(endBytes, size);
  if (!end) return { ok: false, reason: 'not-deck' };

  const directory = await readRange(file, end.offset, end.offset + end.size);
  if (!directory) return { ok: false, reason: 'unreadable' };
  const entries = readZipDirectory(directory, end.count, end.offset);
  if (!entries) return { ok: false, reason: 'not-deck' };

  const [manifest, ...pictures] = entries;
  const written = await readEntry(file, manifest);
  if (!written) return { ok: false, reason: 'unreadable' };
  const content = contentOf(written, manifest);
  const json = content && strictText(content);
  const packed = json === null ? null : decodeFileDeck(json, pictures.map(({ name }) => name));
  return packed ? { ok: true, packed, entries } : { ok: false, reason: 'not-deck' };
}

export interface ReadDeps {
  measure(bytes: Uint8Array): Promise<{ width: number; height: number } | null>;
  add(record: MediaRecord): Promise<boolean>;
  newId(): string;
  now(): number;
  onProgress(done: number, total: number): void;
  stopped(): boolean;
}

export type StoredPhotos =
  | { ok: true; stored: Map<string, string> } // picture file -> media id
  | { ok: false; reason: 'photo' | 'save' | 'unreadable' | 'stopped'; added: string[] }; // media ids to remove

/** Stores the pictures of an opened file one at a time. Never rejects. */
export async function storeFilePhotos(
  file: PickedFile,
  opened: { packed: FileDeck; entries: readonly ZipEntry[] },
  deps: ReadDeps,
): Promise<StoredPhotos> {
  const pictures = opened.entries.slice(1); // the manifest comes first
  const credits = new Map(
    opened.packed.cards.flatMap(({ media }) => (media?.kind === 'wiki' ? [[media.file, media.credit] as const] : [])),
  );
  const stored = new Map<string, string>();
  for (const [index, entry] of pictures.entries()) {
    const kept = deps.stopped() ? 'stopped' : await storePicture(file, entry, credits.get(entry.name), deps);
    if (typeof kept === 'string') return { ok: false, reason: kept, added: [...stored.values()] };
    stored.set(entry.name, kept.id);
    deps.onProgress(index + 1, pictures.length);
  }
  return { ok: true, stored };
}

/** The media id of the stored picture, or why there is none. */
async function storePicture(
  file: PickedFile,
  entry: ZipEntry,
  credit: Credit | undefined,
  deps: ReadDeps,
): Promise<{ id: string } | 'photo' | 'save' | 'unreadable'> {
  const written = await readEntry(file, entry);
  if (!written) return 'unreadable';
  const content = contentOf(written, entry);
  if (!content || !isJpeg(content)) return 'photo';
  const size = await deps.measure(content).catch(() => null);
  if (!size) return 'photo';
  const id = deps.newId();
  const { width, height } = size;
  // A copy, since a record holds a whole buffer and the one that was read also has the header in it.
  const bytes = content.slice().buffer;
  const record: MediaRecord = { id, bytes, type: 'image/jpeg', width, height, createdAt: deps.now() };
  const saved = await deps.add(credit ? { ...record, credit } : record).catch(() => false);
  return saved ? { id } : 'save';
}

/** null when the file cannot be read. */
async function readRange(file: PickedFile, start: number, end: number): Promise<Uint8Array | null> {
  try {
    return await file.read(start, end);
  } catch {
    return null;
  }
}

/** The local header of an entry and the bytes that follow it; null when the file cannot be read. */
function readEntry(file: PickedFile, entry: ZipEntry): Promise<Uint8Array | null> {
  return readRange(file, entry.offset, entry.offset + localHeaderSize(entry) + entry.size);
}

/** The bytes of an entry without its local header, not copied; null when either is not what the directory says. */
function contentOf(written: Uint8Array, entry: ZipEntry): Uint8Array | null {
  const start = localHeaderSize(entry);
  if (!matchesLocalHeader(written.subarray(0, start), entry)) return null;
  const content = written.subarray(start);
  return content.length === entry.size && crc32(content) === entry.crc ? content : null;
}

/** null when the bytes are not UTF-8. A byte order mark stays in the text, for the manifest's own check to refuse. */
function strictText(bytes: Uint8Array): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return null;
  }
}
