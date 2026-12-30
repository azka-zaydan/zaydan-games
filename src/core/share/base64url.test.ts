import { describe, expect, it } from 'vitest';
import { fromBase64Url, toBase64Url } from './base64url';

describe('toBase64Url', () => {
  it('uses the alphabet that is safe in an address, without padding', () => {
    expect(toBase64Url(Uint8Array.of(0xfb, 0xff))).toBe('-_8');
  });
});

describe('fromBase64Url', () => {
  it.each([0, 1, 2, 3, 4, 5])('gives back %i bytes as they were', (length) => {
    const bytes = Uint8Array.from({ length }, (_, i) => 250 - i * 47);
    const text = toBase64Url(bytes);
    expect(text).toHaveLength(Math.ceil((length * 4) / 3));
    expect(fromBase64Url(text)).toEqual(bytes);
  });
  it('gives back every byte value', () => {
    const bytes = Uint8Array.from({ length: 256 }, (_, i) => i);
    expect(toBase64Url(bytes)).toBe(Buffer.from(bytes).toString('base64url'));
    expect(fromBase64Url(toBase64Url(bytes))).toEqual(bytes);
  });
  it('decodes an empty text to no bytes', () => {
    expect(fromBase64Url('')).toEqual(new Uint8Array());
  });
  it.each(['a', 'abcde', 'ab=', 'ab==', 'a b', 'ab+/', 'abé', '-_9', 'ab'])('refuses %j', (text) => {
    expect(fromBase64Url(text)).toBeNull();
  });
});
