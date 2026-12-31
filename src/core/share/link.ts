// The part of a link after the `#`, which holds the deck itself. A browser never sends that part to the server.
import { crc32 } from './crc32';

export const LINK_VERSION = '1';
export const LINK_END = '0'; // the last character of a link, so that one that was cut off is known
export const LINK_DATA_MAX = 16_000; // characters of base64url in a link
export const SHARED_JSON_MAX = 262_144; // bytes of JSON a link may inflate to
export const LINK_LONG = 1_000; // from this many characters a whole link is called long

const CRC_BYTES = 4;

/** `#d=` + LINK_VERSION + data + LINK_END. The last character is never `_`, which chat apps cut off. */
export function linkFragment(data: string): string {
  return `#d=${LINK_VERSION}${data}${LINK_END}`;
}

export type LinkData =
  | { ok: true; data: string }
  | { ok: false; reason: 'none' | 'version' | 'too-long' | 'broken' };

/** The first `#d=` in `text` with the base64url characters behind it, of whatever version; null when there is none. */
export function findFragment(text: string): string | null {
  return /#d=[A-Za-z0-9_-]+/.exec(text)?.[0] ?? null;
}

/** Finds `#d=` followed by base64url characters anywhere in `text` (a whole link, a message with a link in it, a bare fragment). */
export function findLinkData(text: string): LinkData {
  const run = findFragment(text)?.slice('#d='.length);
  if (run === undefined) return { ok: false, reason: 'none' };
  // Versions are digits, so anything else in that place is no link of a later one.
  if (!run.startsWith(LINK_VERSION)) return { ok: false, reason: /^\d/.test(run) ? 'version' : 'broken' };
  const link = run.replace(/0[_-]+$/, LINK_END); // a message in italics puts a `_` right behind the link
  const data = link.slice(LINK_VERSION.length, -LINK_END.length);
  if (!link.endsWith(LINK_END) || data === '') return { ok: false, reason: 'broken' };
  if (data.length > LINK_DATA_MAX) return { ok: false, reason: 'too-long' };
  return { ok: true, data };
}

/** The bytes of a link: the CRC-32 of `json` as 4 bytes, big-endian, then `deflated`. */
export function packLink(json: Uint8Array, deflated: Uint8Array): Uint8Array {
  const bytes = new Uint8Array(CRC_BYTES + deflated.length);
  new DataView(bytes.buffer).setUint32(0, crc32(json));
  bytes.set(deflated, CRC_BYTES);
  return bytes;
}

/** null when there are fewer than 5 bytes. */
export function unpackLink(bytes: Uint8Array): { crc: number; deflated: Uint8Array } | null {
  if (bytes.length <= CRC_BYTES) return null;
  const crc = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0);
  return { crc, deflated: bytes.slice(CRC_BYTES) };
}
