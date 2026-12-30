// Turns a deck into one file that also holds its stored pictures. Storage arrives through `WriteDeps`.
import type { Deck } from '../core/deck/types';
import { mediaIds } from '../core/media/refs';
import type { Credit, MediaRecord } from '../core/media/types';
import { crc32 } from '../core/share/crc32';
import { deckFileName, encodeFileDeck, packDeck } from '../core/share/deck-file';
import { DECK_FILE_MAX, DECK_JSON_MAX, MANIFEST_NAME, isJpeg, zipHeaders } from '../core/share/zip';

type Bytes = Uint8Array<ArrayBuffer>;

/** `P` is what holds a picture until the file is made. */
export interface WriteDeps<P> {
  load(mediaId: string): Promise<MediaRecord | null>;
  keep(bytes: Bytes): P; // for a picture that goes in; its bytes are let go of right after
  onProgress(done: number, total: number): void; // pictures read
}

export type WrittenFile<P> =
  | { ok: true; name: string; parts: (Bytes | P)[]; size: number; left: number } // parts in file order
  | { ok: false; reason: 'too-big' | 'failed' };

interface Content<P> {
  part: P;
  size: number;
  crc: number;
}

/**
 * Never rejects. Reads one picture at a time. A picture that is not `image/jpeg` or cannot be loaded stays behind and
 * counts in `left`.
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

    const { packed, photos, left } = packDeck(deck, stored);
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
    return { ok: true, name: deckFileName(deck.name), parts, size, left };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}

/** The bytes of a picture, not copied; null when it is no JPEG, for which a receiver would refuse the whole file. */
function jpegBytes({ type, bytes }: MediaRecord): Bytes | null {
  const view = new Uint8Array(bytes);
  return type === 'image/jpeg' && isJpeg(view) ? view : null;
}
