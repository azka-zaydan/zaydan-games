// Turns a deck into one file that also holds its stored pictures. Storage arrives through `WriteDeps`.
import type { Deck } from '../core/deck/types';
import { mediaIds } from '../core/media/refs';
import type { Credit, MediaRecord } from '../core/media/types';
import { crc32 } from '../core/share/crc32';
import { deckFileName, encodeFileDeck, packDeck } from '../core/share/deck-file';
import { DECK_FILE_MAX, DECK_JSON_MAX, MANIFEST_NAME, isJpeg, zipHeaders } from '../core/share/zip';

export interface WriteDeps {
  load(mediaId: string): Promise<MediaRecord | null>;
  onProgress(done: number, total: number): void; // pictures read
}

export type WrittenFile =
  | { ok: true; name: string; parts: Uint8Array[]; size: number; left: number } // parts in file order
  | { ok: false; reason: 'too-big' | 'failed' };

interface Content {
  bytes: Uint8Array;
  crc: number;
}

/**
 * Never rejects. Reads one picture at a time. A picture that is not `image/jpeg` or cannot be loaded stays behind and
 * counts in `left`.
 */
export async function writeDeckFile(deck: Deck, deps: WriteDeps, max = DECK_FILE_MAX): Promise<WrittenFile> {
  try {
    const stored = new Map<string, { size: number; credit?: Credit }>();
    const held = new Map<string, Content>(); // the pictures that go in, by media id
    let heldSize = 0;
    const ids = mediaIds(deck);
    for (const [index, id] of ids.entries()) {
      const record = await deps.load(id);
      const bytes = record && jpegBytes(record);
      if (bytes) {
        stored.set(id, { size: bytes.length, credit: record.credit });
        // Pictures are read in the order of the cards, so one that is not used by now is not used later either, and
        // its bytes need not be kept.
        if (packDeck(deck, stored).photos.some(({ mediaId }) => mediaId === id)) {
          held.set(id, { bytes, crc: crc32(bytes) });
          heldSize += bytes.length;
          if (heldSize > max) return { ok: false, reason: 'too-big' }; // before the rest fills the memory
        }
      }
      deps.onProgress(index + 1, ids.length);
    }

    const { packed, photos, left } = packDeck(deck, stored);
    const manifest = new TextEncoder().encode(encodeFileDeck(packed));
    if (manifest.length > DECK_JSON_MAX) return { ok: false, reason: 'too-big' };
    const entries: (Content & { name: string })[] = [{ name: MANIFEST_NAME, bytes: manifest, crc: crc32(manifest) }];
    for (const { mediaId, name } of photos) {
      const content = held.get(mediaId);
      if (!content) throw new Error(`no bytes for ${name}`);
      entries.push({ name, ...content });
    }

    const { locals, tail } = zipHeaders(entries.map(({ name, bytes, crc }) => ({ name, size: bytes.length, crc })));
    const parts = [...locals.flatMap((local, i) => [local, entries[i].bytes]), tail];
    const size = parts.reduce((sum, part) => sum + part.length, 0);
    if (size > max) return { ok: false, reason: 'too-big' };
    return { ok: true, name: deckFileName(deck.name), parts, size, left };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}

/** The bytes of a picture, not copied; null when it is no JPEG, for which a receiver would refuse the whole file. */
function jpegBytes({ type, bytes }: MediaRecord): Uint8Array | null {
  const view = new Uint8Array(bytes);
  return type === 'image/jpeg' && isJpeg(view) ? view : null;
}
