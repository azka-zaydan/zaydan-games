// Base64 for addresses (RFC 4648 section 5), without padding.
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const VALUES: ReadonlyMap<string, number> = new Map([...ALPHABET].map((character, value) => [character, value]));

export function toBase64Url(bytes: Uint8Array): string {
  let text = '';
  let pending = 0; // bits read and not written yet, `count` of them
  let count = 0;
  for (const byte of bytes) {
    pending = (pending << 8) | byte;
    count += 8;
    while (count >= 6) {
      count -= 6;
      text += ALPHABET[pending >> count];
      pending &= (1 << count) - 1;
    }
  }
  return count > 0 ? text + ALPHABET[pending << (6 - count)] : text;
}

/**
 * null unless every character is of the alphabet and the length is one a whole number of bytes gives (never 1 mod 4)
 * and the unused bits of the last character are zero.
 */
export function fromBase64Url(text: string): Uint8Array | null {
  if (text.length % 4 === 1) return null;
  const bytes = new Uint8Array(Math.floor((text.length * 3) / 4));
  let length = 0;
  let pending = 0;
  let count = 0;
  for (const character of text) {
    const value = VALUES.get(character);
    if (value === undefined) return null;
    pending = (pending << 6) | value;
    count += 6;
    if (count >= 8) {
      count -= 8;
      bytes[length++] = pending >> count;
      pending &= (1 << count) - 1;
    }
  }
  return pending === 0 ? bytes : null;
}
