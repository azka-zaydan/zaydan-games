// Turns a deck into a link that holds the deck itself, and such a link back into a deck. What the browser does arrives through `LinkDeps`.
import type { Deck } from '../core/deck/types';
import type { Credit } from '../core/media/types';
import { fromBase64Url, toBase64Url } from '../core/share/base64url';
import { crc32 } from '../core/share/crc32';
import {
  LINK_DATA_MAX,
  LINK_LONG,
  SHARED_JSON_MAX,
  findLinkData,
  linkFragment,
  packLink,
  unpackLink,
} from '../core/share/link';
import { commonsFile, decodeShared, encodeShared, shareDeck, type SharedDeck } from '../core/share/shared';
import { strictText } from './strict-text';

export interface LinkDeps {
  deflate(bytes: Uint8Array): Promise<Uint8Array>;
  inflate(bytes: Uint8Array, max: number): Promise<Uint8Array | null>;
  credit(mediaId: string): Promise<Credit | null>; // of a stored picture
}

export type MadeLink =
  // merged: cards that stay behind because another one has their text; long: the whole url has LINK_LONG characters or more
  | { ok: true; url: string; left: number; merged: number; long: boolean }
  | { ok: false; reason: 'too-long' | 'empty' | 'failed' }; // empty: no card shows anything

/** `base` is the page's address without query and fragment, e.g. "https://host/jidatan/". Never rejects. */
export async function makeLink(deck: Deck, base: string, deps: LinkDeps): Promise<MadeLink> {
  try {
    const { shared, left, merged } = shareDeck(deck, await commonsFiles(deck, deps));
    if (shared.cards.length === 0) return { ok: false, reason: 'empty' }; // no receiver takes it
    const json = new TextEncoder().encode(encodeShared(shared));
    const data = toBase64Url(packLink(json, await deps.deflate(json)));
    if (data.length > LINK_DATA_MAX) return { ok: false, reason: 'too-long' };
    const url = base + linkFragment(data);
    return { ok: true, url, left, merged, long: url.length >= LINK_LONG };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}

export type ReadLink =
  | { ok: true; shared: SharedDeck }
  | { ok: false; reason: 'none' | 'version' | 'too-long' | 'broken' };

/** A shared deck from any text that holds a link. `broken` covers base64, inflate, CRC-32 and `decodeShared`. Never rejects. */
export async function readLink(text: string, deps: LinkDeps): Promise<ReadLink> {
  const found = findLinkData(text);
  if (!found.ok) return found;
  const shared = await unpackShared(found.data, deps).catch(() => null);
  return shared ? { ok: true, shared } : { ok: false, reason: 'broken' };
}

async function unpackShared(data: string, deps: LinkDeps): Promise<SharedDeck | null> {
  const bytes = fromBase64Url(data);
  const parts = bytes && unpackLink(bytes);
  if (!parts) return null;
  const json = await deps.inflate(parts.deflated, SHARED_JSON_MAX);
  if (!json || crc32(json) !== parts.crc) return null;
  const text = strictText(json);
  return text === null ? null : decodeShared(text);
}

/** The Commons files of the deck's Wikipedia pictures, by media id. One whose credit does not name its file is not in it. */
async function commonsFiles(deck: Deck, deps: LinkDeps): Promise<Map<string, string>> {
  const ids = new Set(deck.cards.flatMap(({ media }) => (media?.kind === 'wiki' ? [media.mediaId] : [])));
  const files = new Map<string, string>();
  // One after another: a credit is stored with its picture, so asking for all would read every picture at once.
  for (const id of ids) {
    const credit = await deps.credit(id);
    const file = credit && commonsFile(credit);
    if (file) files.set(id, file);
  }
  return files;
}
