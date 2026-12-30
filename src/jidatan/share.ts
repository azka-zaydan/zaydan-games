// Turns a deck into a link that holds the deck itself. What the browser does arrives through `LinkDeps`.
import type { Deck } from '../core/deck/types';
import type { Credit } from '../core/media/types';
import { toBase64Url } from '../core/share/base64url';
import { LINK_DATA_MAX, LINK_LONG, linkFragment, packLink } from '../core/share/link';
import { commonsFile, encodeShared, shareDeck } from '../core/share/shared';

export interface LinkDeps {
  deflate(bytes: Uint8Array): Promise<Uint8Array>;
  inflate(bytes: Uint8Array, max: number): Promise<Uint8Array | null>;
  credit(mediaId: string): Promise<Credit | null>; // of a stored picture
}

export type MadeLink =
  | { ok: true; url: string; left: number; long: boolean } // long: the whole url has LINK_LONG characters or more
  | { ok: false; reason: 'too-long' | 'failed' };

/** `base` is the page's address without query and fragment, e.g. "https://host/jidatan/". Never rejects. */
export async function makeLink(deck: Deck, base: string, deps: LinkDeps): Promise<MadeLink> {
  try {
    const { shared, left } = shareDeck(deck, await commonsFiles(deck, deps));
    const json = new TextEncoder().encode(encodeShared(shared));
    const data = toBase64Url(packLink(json, await deps.deflate(json)));
    if (data.length > LINK_DATA_MAX) return { ok: false, reason: 'too-long' };
    const url = base + linkFragment(data);
    return { ok: true, url, left, long: url.length >= LINK_LONG };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}

/** The Commons files of the deck's Wikipedia pictures, by media id. One whose credit does not name its file is not in it. */
async function commonsFiles(deck: Deck, deps: LinkDeps): Promise<Map<string, string>> {
  const ids = new Set(deck.cards.flatMap(({ media }) => (media?.kind === 'wiki' ? [media.mediaId] : [])));
  const files = new Map<string, string>();
  await Promise.all(
    [...ids].map(async (id) => {
      const credit = await deps.credit(id);
      const file = credit && commonsFile(credit);
      if (file) files.set(id, file);
    }),
  );
  return files;
}
