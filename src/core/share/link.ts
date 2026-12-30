// The part of a link after the `#`, which holds the deck itself. A browser never sends that part to the server.
import { crc32 } from './crc32';

export const LINK_VERSION = '1';
export const LINK_DATA_MAX = 16_000; // characters of base64url in a link
export const SHARED_JSON_MAX = 262_144; // bytes of JSON a link may inflate to
export const LINK_LONG = 1_000; // from this many characters a whole link is called long

const CRC_BYTES = 4;

/** `#d=` + data + LINK_VERSION. The last character is never `_`, which chat apps cut off. */
export function linkFragment(data: string): string {
  return `#d=${data}${LINK_VERSION}`;
}

export type LinkData = { ok: true; data: string } | { ok: false; reason: 'none' | 'version' | 'too-long' };

/** Finds `#d=` followed by base64url characters anywhere in `text` (a whole link, a message with a link in it, a bare fragment). */
export function findLinkData(text: string): LinkData {
  const found = /#d=([A-Za-z0-9_-]+)([A-Za-z0-9_-])/.exec(text);
  if (!found) return { ok: false, reason: 'none' };
  const [, data, version] = found;
  if (version !== LINK_VERSION) return { ok: false, reason: 'version' };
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
